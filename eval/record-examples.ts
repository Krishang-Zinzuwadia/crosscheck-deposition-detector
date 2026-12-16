/**
 * Records the built-in examples' "saved analysis" from a real model run.
 *
 *   npx jiti eval/record-examples.ts                       # all five examples
 *   npx jiti eval/record-examples.ts --case state-v-webb   # re-record one, keep the rest
 *   npx jiti eval/record-examples.ts --model gpt-4.1       # another OpenAI model
 *
 * For each sample case in src/data/sampleCases.ts it calls extractWithLlm once
 * (provider 'openai', opposing-counsel review on: two API calls), retrying once on
 * error. Candidates are renamed `${short}-${n}` in deposition order and the review's
 * candidateIds follow; nothing else is changed. The result is written to
 * src/server/recordedExamples.ts after each case, which replay mode serves.
 *
 * The OpenAI key comes from the environment or .env.local; its value is never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_CASES } from '../src/data/sampleCases';
import { groundQuote } from '../src/engine/grounding';
import { parseTranscript } from '../src/engine/parser';
import type { DefenseRebuttal, LlmCandidate, ParsedTranscript, SampleCase } from '../src/engine/types';
import { extractWithLlm, type LlmExtractionResult } from '../src/server/llmExtractor';
import { RECORDED_EXAMPLES } from '../src/server/recordedExamples';
import { transcriptPairFingerprint, type RecordedExample } from '../src/server/replayFixtures';
import { loadEnvFile } from './lib/env';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = path.join(ROOT, 'src', 'server', 'recordedExamples.ts');

/** Readable id prefix per example, used in tests (webb-1, vance-3, ...). */
const SHORT_IDS: Record<string, string> = {
  'state-v-webb': 'webb',
  'apex-v-vance': 'vance',
  'mercer-v-st-jude': 'mercer',
  'horizon-logistics-control': 'horizon',
  'sterling-bank-morales': 'morales',
};

function parseArgs(argv: string[]): { caseId: string | null; model: string | undefined } {
  let caseId: string | null = null;
  let model: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--case') caseId = argv[++i] ?? null;
    else if (argv[i] === '--model') model = argv[++i];
    else throw new Error(`Unknown argument "${argv[i]}". Usage: record-examples.ts [--case <id>] [--model <id>]`);
  }
  if (caseId && !SAMPLE_CASES.some((c) => c.id === caseId)) {
    throw new Error(`No sample case "${caseId}". Known: ${SAMPLE_CASES.map((c) => c.id).join(', ')}`);
  }
  return { caseId, model };
}

/** Where a quote sits in its deposition: grounded offset, else the cited turn, else last. */
function positionOf(quote: string, turnId: string | null, target: ParsedTranscript, other: ParsedTranscript): number {
  const grounding = groundQuote(quote, target, other, turnId);
  if (grounding.matchType !== 'UNGROUNDED') return grounding.charStart;
  const turn = target.turns.find((t) => t.turnId === turnId);
  return turn ? turn.answerCharStart : Number.MAX_SAFE_INTEGER;
}

/** Renames candidates `${short}-${n}` in deposition-1 order (then deposition 2), and the rebuttals with them. */
function renumber(
  short: string,
  result: LlmExtractionResult,
  t1: ParsedTranscript,
  t2: ParsedTranscript,
): { candidates: LlmCandidate[]; rebuttals: DefenseRebuttal[] } {
  const ids = result.candidates.map((c) => c.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error(`model returned duplicate candidate ids (${ids.join(', ')}); its review cannot be matched`);
  }
  const ordered = result.candidates
    .map((c) => ({ c, p1: positionOf(c.t1Quote, c.t1TurnId, t1, t2), p2: positionOf(c.t2Quote, c.t2TurnId, t2, t1) }))
    .sort((a, b) => a.p1 - b.p1 || a.p2 - b.p2) // stable: ties keep the model's order
    .map(({ c }) => c);

  const newId = new Map(ordered.map((c, i) => [c.id, `${short}-${i + 1}`]));
  const order = new Map(ordered.map((c, i) => [c.id, i]));
  return {
    candidates: ordered.map((c) => ({ ...c, id: newId.get(c.id)! })),
    rebuttals: [...result.rebuttals]
      .sort((a, b) => order.get(a.candidateId)! - order.get(b.candidateId)!)
      .map((r) => ({ ...r, candidateId: newId.get(r.candidateId)! })),
  };
}

async function record(sample: SampleCase, apiKey: string, model: string | undefined): Promise<RecordedExample> {
  const t1 = parseTranscript(sample.transcript1, 'Deposition 1');
  const t2 = parseTranscript(sample.transcript2, 'Deposition 2');
  const result = await extractWithLlm({
    transcript1: t1,
    transcript2: t2,
    provider: 'openai',
    openAiApiKey: apiKey,
    model,
    enableDefenseReconciler: true,
  });
  // extractWithLlm keeps the extraction when the review fails; a recording needs both.
  if (!result.defenseReconcilerUsed) throw new Error('the opposing-counsel review returned nothing');

  return {
    caseId: sample.id,
    provider: result.providerUsed,
    model: result.modelUsed,
    recordedAt: new Date().toISOString(),
    transcriptFingerprint: transcriptPairFingerprint(sample.transcript1, sample.transcript2),
    ...renumber(SHORT_IDS[sample.id], result, t1, t2),
  };
}

/** Error text with anything shaped like an API key masked (provider messages can echo part of one). */
function redact(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/\b(sk|sk-ant|sk-proj)-[A-Za-z0-9_*-]{4,}/g, '$1-[redacted]');
}

function countBy<T>(items: T[], key: (item: T) => string): string {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${n} ${k}`).join(', ') || 'none';
}

function writeRecordings(examples: Record<string, RecordedExample>): void {
  const ordered = SAMPLE_CASES.map((c) => examples[c.id]).filter((e): e is RecordedExample => Boolean(e));
  const header = [
    '// GENERATED by eval/record-examples.ts. Do not edit by hand; re-record instead:',
    '//   npx jiti eval/record-examples.ts [--case <id>]',
    '//',
    '// Real model output for the built-in examples in src/data/sampleCases.ts: the',
    "// extraction candidates and the opposing-counsel review exactly as extractWithLlm",
    '// returned them, except that candidate ids are renamed `<case>-<n>` in deposition',
    '// order (the review is renamed with them). Replay mode serves these unchanged; every',
    '// type and score shown is computed from them by src/engine when the example opens.',
    '//',
    ...ordered.map(
      (e) =>
        `//   ${e.caseId.padEnd(26)} ${e.provider}/${e.model}  recorded ${e.recordedAt}  ` +
        `${e.candidates.length} candidates, ${e.rebuttals.length} rebuttals`,
    ),
    '',
    "import type { RecordedExample } from './replayFixtures';",
    '',
    '',
  ];
  const body = ordered.map((e) => `  ${JSON.stringify(e.caseId)}: ${JSON.stringify(e, null, 2).replace(/\n/g, '\n  ')},`);
  fs.writeFileSync(
    OUT_FILE,
    `${header.join('\n')}export const RECORDED_EXAMPLES: Record<string, RecordedExample> = {\n${body.join('\n')}\n};\n`,
    'utf8',
  );
}

async function main(): Promise<void> {
  const { caseId, model } = parseArgs(process.argv.slice(2));
  loadEnvFile(path.join(ROOT, '.env.local'));
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set (environment or .env.local).');

  const examples: Record<string, RecordedExample> = { ...RECORDED_EXAMPLES };
  const failed: string[] = [];

  for (const sample of SAMPLE_CASES.filter((c) => !caseId || c.id === caseId)) {
    let recorded: RecordedExample | null = null;
    for (let attempt = 1; attempt <= 2 && !recorded; attempt += 1) {
      const started = Date.now();
      try {
        recorded = await record(sample, apiKey, model);
        const secs = ((Date.now() - started) / 1000).toFixed(0);
        console.log(
          `${sample.id}: ${recorded.model}, ${secs}s; ${recorded.candidates.length} candidates ` +
            `(${countBy(recorded.candidates, (c) => c.candidateType)}), ${recorded.rebuttals.length} rebuttals`,
        );
      } catch (err) {
        console.error(`${sample.id}: attempt ${attempt} failed: ${redact(err)}`);
      }
    }
    if (recorded) {
      examples[sample.id] = recorded;
      writeRecordings(examples);
    } else {
      failed.push(sample.id);
    }
  }

  console.log(`Wrote ${path.relative(ROOT, OUT_FILE)}.`);
  if (failed.length > 0) {
    console.error(`Not recorded (previous recording kept, if any): ${failed.join(', ')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(redact(err));
  process.exitCode = 1;
});
