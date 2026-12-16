/**
 * CrossCheck classification eval. Run with `npm run eval -- [flags]` (see eval/run.mjs);
 * options arrive as EVAL_* environment variables. Each case is analysed in-process
 * through runAnalysis (the same code path as POST /api/analyze), scored against its
 * labels, and written to eval/results/<timestamp>-<mode>.json + .md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import type { AnalysisReport, AnalyzedFinding, LlmProviderPreference } from '@/engine/types';
import { runAnalysis, type AnalysisMode } from '@/server/analyze';
import { LlmExtractorError } from '@/server/llmExtractor';
import { loadCases, type LoadedCase } from './lib/cases';
import { loadEnvFile } from './lib/env';
import {
  addCounts,
  emptyCounts,
  isNegativeControl,
  itemConsistency,
  scoreCase,
  type FindingRecord,
  type ItemConsistency,
  type QuoteSide,
} from './lib/metrics';
import {
  computeRates,
  formatConsole,
  formatMarkdown,
  type CaseRecord,
  type EvalResults,
  type RunAudit,
  type RunRecord,
} from './lib/report';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MODES: readonly AnalysisMode[] = ['live', 'local', 'replay', 'auto'];
const PROVIDERS: readonly LlmProviderPreference[] = ['auto', 'openai', 'anthropic'];

interface EvalOptions {
  mode: AnalysisMode;
  provider: LlmProviderPreference;
  dir: string;
  runs: number;
  concurrency: number;
  model: string | null;
  filter: string | null;
  defense: boolean;
  outDir: string;
}

function positiveInt(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer (got "${raw}")`);
  return n;
}

function readOptions(env: NodeJS.ProcessEnv): EvalOptions {
  const mode = (env.EVAL_MODE || 'local') as AnalysisMode;
  if (!MODES.includes(mode)) throw new Error(`EVAL_MODE must be one of ${MODES.join(', ')} (got "${mode}")`);
  const provider = (env.EVAL_PROVIDER || 'auto') as LlmProviderPreference;
  if (!PROVIDERS.includes(provider)) {
    throw new Error(`EVAL_PROVIDER must be one of ${PROVIDERS.join(', ')} (got "${provider}")`);
  }
  return {
    mode,
    provider,
    dir: path.resolve(ROOT, env.EVAL_DIR || 'eval/cases'),
    runs: positiveInt('EVAL_RUNS', env.EVAL_RUNS, 1),
    concurrency: positiveInt('EVAL_CONCURRENCY', env.EVAL_CONCURRENCY, 3),
    model: env.EVAL_MODEL?.trim() || null,
    filter: env.EVAL_FILTER?.trim() || null,
    defense: env.EVAL_DEFENSE !== 'false',
    outDir: path.resolve(ROOT, env.EVAL_OUT || 'eval/results'),
  };
}

function rel(p: string): string {
  const r = path.relative(ROOT, p);
  return (r.startsWith('..') ? p : r).split(path.sep).join('/');
}

function stamp(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

function quoteSide(g: AnalyzedFinding['t1Grounding']): QuoteSide {
  return {
    requested: g.requestedQuote,
    verified: g.verifiedQuote,
    matchType: g.matchType,
    score: g.groundingScore,
    citation: g.citation,
    turnId: g.turnId,
  };
}

function toFindingRecord(f: AnalyzedFinding): FindingRecord {
  const score = (f.confidence as { finalScore?: unknown } | undefined)?.finalScore;
  return {
    id: f.id,
    topic: f.topic,
    finalType: f.finalType,
    llmType: f.llmCandidateType,
    overridden: f.overridden,
    ruleId: f.classification.ruleId,
    reason: f.classification.reason,
    confidence: typeof score === 'number' ? score : null,
    mechanism: f.contradictionMechanism,
    t1: quoteSide(f.t1Grounding),
    t2: quoteSide(f.t2Grounding),
    defense: f.defenseRebuttal
      ? { reconcilable: f.defenseRebuttal.reconcilable, basis: f.defenseRebuttal.reconciliationBasis }
      : null,
  };
}

function pickAudit(report: AnalysisReport): RunAudit {
  const a = report.audit;
  return {
    executionMode: a.executionMode,
    providerUsed: a.providerUsed,
    modelUsed: a.modelUsed,
    defenseReconcilerUsed: a.defenseReconcilerUsed,
    totalCandidatesExtracted: a.totalCandidatesExtracted,
    activeCount: a.activeCount,
    suppressedCount: a.suppressedCount,
    deterministicOverrideCount: a.deterministicOverrideCount,
  };
}

async function runPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

it('CrossCheck classification eval', async () => {
  const started = new Date();
  const opts = readOptions(process.env);
  const loadedKeys = loadEnvFile(path.join(ROOT, '.env.local'));

  // Same key resolution as the route (no request headers here).
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || undefined;
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim() || undefined;
  const secrets = [openAiKey, anthropicKey].filter((k): k is string => Boolean(k && k.length >= 8));
  const redact = (s: string) => {
    let out = s;
    for (const k of secrets) out = out.split(k).join('[redacted]');
    return out.replace(/\bsk-[A-Za-z0-9_\-*]{8,}/g, '[redacted]');
  };

  if (opts.mode === 'live') {
    const missing =
      opts.provider === 'openai'
        ? !openAiKey
        : opts.provider === 'anthropic'
          ? !anthropicKey
          : !openAiKey && !anthropicKey;
    if (missing) {
      throw new Error(`--mode live needs an API key for provider "${opts.provider}" (environment or .env.local).`);
    }
  }

  const { cases, errors: loadErrors } = loadCases(opts.dir, opts.filter ?? undefined);
  console.log(
    `\nCrossCheck eval: ${cases.length} case(s) from ${rel(opts.dir)}${opts.filter ? ` matching "${opts.filter}"` : ''}, ` +
      `mode=${opts.mode} provider=${opts.provider} runs=${opts.runs} concurrency=${opts.concurrency}` +
      `${loadedKeys.length ? `; .env.local supplied ${loadedKeys.join(', ')}` : ''}`,
  );
  for (const e of loadErrors) console.log(`  ! ${e.file}: ${e.message}`);
  expect(cases.length, 'no eval cases found').toBeGreaterThan(0);

  const jobs = cases.flatMap((c) => Array.from({ length: opts.runs }, (_, r) => ({ c, run: r + 1 })));
  const records = new Map<string, RunRecord[]>(cases.map((c) => [c.id, []]));
  let done = 0;

  await runPool(jobs, opts.concurrency, async ({ c, run }: { c: LoadedCase; run: number }) => {
    const t0 = Date.now();
    let record: RunRecord;
    try {
      const report = await runAnalysis({
        transcript1: c.transcript1,
        transcript2: c.transcript2,
        mode: opts.mode,
        provider: opts.provider,
        enableDefenseReconciler: opts.defense,
        model: opts.model ?? undefined,
        openAiKey,
        anthropicKey,
        startedAtMs: t0,
      });
      const findings = report.allFindings.map(toFindingRecord);
      record = {
        caseId: c.id,
        run,
        durationMs: Date.now() - t0,
        error: null,
        audit: pickAudit(report),
        findings,
        score: scoreCase(c.expected, findings),
      };
    } catch (err) {
      record = {
        caseId: c.id,
        run,
        durationMs: Date.now() - t0,
        error: {
          code: err instanceof LlmExtractorError ? err.code : 'INTERNAL_ERROR',
          message: redact(err instanceof Error ? err.message : String(err)),
        },
        audit: null,
        findings: [],
        score: null,
      };
    }
    records.get(c.id)!.push(record);
    done += 1;
    const what = record.error
      ? `ERROR ${record.error.code}`
      : `${record.audit!.modelUsed ?? record.audit!.executionMode}  candidates=${record.audit!.totalCandidatesExtracted} ` +
        `active=${record.audit!.activeCount} suppressed=${record.audit!.suppressedCount}`;
    console.log(
      `  [${done}/${jobs.length}] ${c.id}${opts.runs > 1 ? ` r${run}` : ''}  ${(record.durationMs / 1000).toFixed(1)}s  ${what}`,
    );
  });

  // ---- Aggregate ----------------------------------------------------------
  const caseRecords: CaseRecord[] = cases.map((c) => {
    const runs = records.get(c.id)!.sort((a, b) => a.run - b.run);
    const counts = emptyCounts();
    for (const r of runs) if (r.score) addCounts(counts, r.score.counts);
    const scored = runs.filter((r) => r.score);
    const consistency = opts.runs > 1 && scored.length > 0 ? itemConsistency(scored.map((r) => r.score!.items)) : null;
    return {
      id: c.id,
      title: c.title,
      format: c.format,
      file: c.file,
      negativeControl: isNegativeControl(c.expected),
      labelWarnings: c.labelWarnings,
      expected: c.expected,
      counts,
      consistency,
      runs,
    };
  });

  const total = emptyCounts();
  for (const cr of caseRecords) addCounts(total, cr.counts);
  const allConsistency: ItemConsistency[] | undefined =
    opts.runs > 1 ? caseRecords.flatMap((cr) => cr.consistency ?? []) : undefined;
  const perRun = Array.from({ length: opts.runs }, (_, i) => {
    const counts = emptyCounts();
    for (const cr of caseRecords) {
      const r = cr.runs.find((x) => x.run === i + 1);
      if (r?.score) addCounts(counts, r.score.counts);
    }
    return { run: i + 1, counts, rates: computeRates(counts) };
  });

  const allRuns = caseRecords.flatMap((cr) => cr.runs);
  const errorCount = allRuns.filter((r) => r.error).length;
  const unique = (xs: Array<string | null | undefined>) => [...new Set(xs.filter((x): x is string => Boolean(x)))];

  fs.mkdirSync(opts.outDir, { recursive: true });
  let base = path.join(opts.outDir, `${stamp(started)}-${opts.mode}`);
  for (let n = 2; fs.existsSync(`${base}.json`); n += 1) base = path.join(opts.outDir, `${stamp(started)}-${opts.mode}-${n}`);
  const resultsFile = `${base}.json`;
  const summaryFile = `${base}.md`;

  const results: EvalResults = {
    meta: {
      timestamp: started.toISOString(),
      mode: opts.mode,
      provider: opts.provider,
      model: opts.model,
      modelsUsed: unique(allRuns.map((r) => r.audit?.modelUsed)),
      executionModes: unique(allRuns.map((r) => r.audit?.executionMode)),
      defense: opts.defense,
      runs: opts.runs,
      concurrency: opts.concurrency,
      dir: rel(opts.dir),
      filter: opts.filter,
      durationMs: Date.now() - started.getTime(),
      caseCount: cases.length,
      jobCount: jobs.length,
      errorCount,
      loadErrors,
      resultsFile: rel(resultsFile),
      summaryFile: rel(summaryFile),
    },
    aggregate: { counts: total, rates: computeRates(total, allConsistency), perRun },
    cases: caseRecords,
  };

  fs.writeFileSync(resultsFile, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  fs.writeFileSync(summaryFile, `${formatMarkdown(results)}\n`, 'utf8');
  console.log(formatConsole(results));

  expect(loadErrors, 'some case files could not be loaded (see Errors above)').toEqual([]);
  expect(errorCount, `${errorCount} case run(s) failed (see Errors above); metrics are incomplete`).toBe(0);
});
