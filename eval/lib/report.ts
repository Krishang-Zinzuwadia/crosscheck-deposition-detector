import {
  ACTUAL_TYPES,
  LABEL_TYPES,
  ratio,
  type CaseScore,
  type Counts,
  type ExpectedItem,
  type FindingRecord,
  type ItemConsistency,
  type TopicRelation,
  type UnmatchedFinding,
} from './metrics';
import type { CaseLoadError } from './cases';

// ----------------------------------------------------------------------------
// Results file shape
// ----------------------------------------------------------------------------

export interface RunAudit {
  executionMode: string;
  providerUsed: string;
  modelUsed: string | null;
  defenseReconcilerUsed: boolean;
  totalCandidatesExtracted: number;
  activeCount: number;
  suppressedCount: number;
  deterministicOverrideCount: number;
}

export interface RunRecord {
  caseId: string;
  run: number;
  durationMs: number;
  error: { code: string; message: string } | null;
  audit: RunAudit | null;
  findings: FindingRecord[];
  score: CaseScore | null;
}

export interface CaseRecord {
  id: string;
  title: string;
  format: string;
  file: string;
  negativeControl: boolean;
  labelWarnings: string[];
  expected: ExpectedItem[];
  counts: Counts;
  consistency: ItemConsistency[] | null;
  runs: RunRecord[];
}

export interface EvalMeta {
  timestamp: string;
  mode: string;
  provider: string;
  model: string | null;
  modelsUsed: string[];
  executionModes: string[];
  defense: boolean;
  runs: number;
  concurrency: number;
  dir: string;
  filter: string | null;
  durationMs: number;
  caseCount: number;
  jobCount: number;
  errorCount: number;
  loadErrors: CaseLoadError[];
  resultsFile: string;
  summaryFile: string;
}

export interface Rates {
  recall: number | null;
  /** Lenient: also counts a same-topic, different-pair active finding as found. */
  topicRecall: number | null;
  typeAccuracy: number | null;
  llmTypeAccuracy: number | null;
  fpHandling: number | null;
  precision: number | null;
  stableItems: number | null;
}

export interface EvalResults {
  meta: EvalMeta;
  aggregate: {
    counts: Counts;
    rates: Rates;
    perRun: Array<{ run: number; counts: Counts; rates: Rates }>;
  };
  cases: CaseRecord[];
}

export function computeRates(c: Counts, consistency?: ItemConsistency[]): Rates {
  return {
    recall: ratio(c.found, c.positives),
    topicRecall: ratio(c.topicFound, c.positives),
    typeAccuracy: ratio(c.typeCorrect, c.matched),
    llmTypeAccuracy: ratio(c.llmTypeCorrect, c.matched),
    fpHandling: ratio(c.fpPass, c.fpItems),
    precision: ratio(c.activeMatchedPositive, c.active),
    stableItems: consistency ? ratio(consistency.filter((i) => i.consistent).length, consistency.length) : null,
  };
}

// ----------------------------------------------------------------------------
// Formatting helpers
// ----------------------------------------------------------------------------

function pct(r: number | null): string {
  return r === null ? '-' : `${Math.round(r * 100)}%`;
}

function frac(n: number, d: number): string {
  return d === 0 ? '-' : `${n}/${d}`;
}

function fracPct(n: number, d: number): string {
  return d === 0 ? '-' : `${n}/${d} ${pct(n / d)}`;
}

function pad(s: string, w: number): string {
  return s.length >= w ? s : s + ' '.repeat(w - s.length);
}

function padL(s: string, w: number): string {
  return s.length >= w ? s : ' '.repeat(w - s.length) + s;
}

function clip(s: string, max = 90): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3)}...`;
}

function q(s: string, max = 90): string {
  return `"${clip(s, max)}"`;
}

function overridesCell(c: Counts): string {
  const o = c.overrides;
  return `${o.toward}/${o.away}/${o.lateral}/${o.unlabeled}`;
}

const CONSOLE_LIST_LIMIT = 15;

const VIA_TEXT: Record<TopicRelation['via'][number], string> = {
  't1-quote': 'D1 quote',
  't2-quote': 'D2 quote',
  't1-answer': 'D1 answer',
  't2-answer': 'D2 answer',
};

/** "#2 (D1 quote, D1 answer); #4 (D2 answer)" */
function relatedText(u: UnmatchedFinding): string {
  return u.related.map((r) => `#${r.index + 1} (${r.via.map((v) => VIA_TEXT[v]).join(', ')})`).join('; ');
}

const SHORT: Record<string, string> = {
  DIRECT: 'DIRECT',
  INFERENTIAL: 'INFER',
  FALSE_POSITIVE: 'FP',
  MISSING: 'MISSING',
};

function runTag(c: CaseRecord, r: RunRecord, runs: number): string {
  return runs > 1 ? `${c.id} r${r.run}` : c.id;
}

interface Row {
  name: string;
  counts: Counts;
  negativeControl: boolean;
  errors: number;
}

function tableRows(results: EvalResults): Row[] {
  return results.cases.map((c) => ({
    name: c.id,
    counts: c.counts,
    negativeControl: c.negativeControl,
    errors: c.runs.filter((r) => r.error).length,
  }));
}

function headline(results: EvalResults): string {
  const { counts: c, rates } = results.aggregate;
  // Type accuracy per labelled type, among the items that were found at all.
  const typeOf = (e: 'DIRECT' | 'INFERENTIAL') => {
    const row = c.confusion[e];
    return fracPct(row[e], row.DIRECT + row.INFERENTIAL + row.FALSE_POSITIVE);
  };
  const fp = c.confusion.FALSE_POSITIVE;
  const parts = [
    `recall ${fracPct(c.found, c.positives)} (topic-level ${fracPct(c.topicFound, c.positives)})`,
    `type-acc ${fracPct(c.typeCorrect, c.matched)} (direct ${typeOf('DIRECT')}, inferential ${typeOf('INFERENTIAL')})`,
    `llm-type-acc ${fracPct(c.llmTypeCorrect, c.matched)}`,
    `FP-handled ${fracPct(c.fpPass, c.fpItems)} (${fp.FALSE_POSITIVE} dismissed, ${fp.MISSING} never raised)`,
    `precision ${fracPct(c.activeMatchedPositive, c.active)}`,
    `neg-ctrl active ${c.negativeControls === 0 ? '-' : `${c.negativeControlActive} in ${c.negativeControls} case-run(s)`}`,
    `unmatched ${c.unmatchedActive} (${c.sameTopicActive} same-topic, ${c.unmatchedActive - c.sameTopicActive} extra)`,
    `overrides +${c.overrides.toward}/-${c.overrides.away}/~${c.overrides.lateral}/?${c.overrides.unlabeled}`,
  ];
  if (rates.stableItems !== null) parts.push(`stable items ${pct(rates.stableItems)}`);
  return parts.join(' | ');
}

// ----------------------------------------------------------------------------
// Console summary
// ----------------------------------------------------------------------------

export function formatConsole(results: EvalResults): string {
  const { meta } = results;
  const out: string[] = [];
  const multi = meta.runs > 1;

  out.push('');
  out.push(
    `CrossCheck eval  mode=${meta.mode} provider=${meta.provider} model=${meta.modelsUsed.join(',') || meta.model || '-'} ` +
      `defense=${meta.defense ? 'on' : 'off'} cases=${meta.caseCount} runs=${meta.runs} ` +
      `(${(meta.durationMs / 1000).toFixed(1)}s, ${meta.errorCount} error(s))`,
  );
  out.push(headline(results));
  out.push('');

  const header =
    `${pad('case', 34)}${padL('recall', 8)}${padL('topic', 7)}${padL('type', 8)}${padL('llm', 8)}${padL('FP-ok', 7)}` +
    `${padL('neg', 5)}${padL('same', 6)}${padL('extra', 6)}${padL('dup', 5)}  ovr +/-/~/?`;
  out.push(header);
  out.push('-'.repeat(header.length));
  const rows = tableRows(results);
  const total: Row = {
    name: 'TOTAL',
    counts: results.aggregate.counts,
    negativeControl: results.aggregate.counts.negativeControls > 0,
    errors: meta.errorCount,
  };
  for (const r of [...rows, total]) {
    if (r === total) out.push('-'.repeat(header.length));
    const c = r.counts;
    out.push(
      `${pad(clip(r.name, 33) + (r.errors ? ' !' : ''), 34)}${padL(frac(c.found, c.positives), 8)}` +
        `${padL(frac(c.topicFound, c.positives), 7)}` +
        `${padL(frac(c.typeCorrect, c.matched), 8)}${padL(frac(c.llmTypeCorrect, c.matched), 8)}` +
        `${padL(frac(c.fpPass, c.fpItems), 7)}${padL(r.negativeControl ? String(c.negativeControlActive) : '-', 5)}` +
        `${padL(String(c.sameTopicActive), 6)}${padL(String(c.unmatchedActive - c.sameTopicActive), 6)}` +
        `${padL(String(c.duplicateActive), 5)}  ${overridesCell(c)}`,
    );
  }
  out.push('  recall = expected DIRECT/INFERENTIAL found active (strict pair match); topic = also counting a');
  out.push('  same-topic finding; type/llm = final/LLM type right on matched items; neg = active in negative controls;');
  out.push('  unmatched active split into same = same topic, different pair / extra = unrelated to any label;');
  out.push('  dup = active duplicates; ovr = overrides toward/away/lateral to the label, ? = unlabeled');

  out.push('');
  out.push('Confusion (rows = label, cols = final type; FP = suppressed):');
  out.push(`  ${pad('', 16)}${ACTUAL_TYPES.map((a) => padL(SHORT[a], 9)).join('')}`);
  for (const e of LABEL_TYPES) {
    const row = results.aggregate.counts.confusion[e];
    out.push(`  ${pad(e, 16)}${ACTUAL_TYPES.map((a) => padL(String(row[a]), 9)).join('')}`);
  }

  // Each entry is one or more lines; the console shows the first CONSOLE_LIST_LIMIT per section.
  const misses: string[][] = [];
  const sameTopic: string[][] = [];
  const extras: string[][] = [];
  const overrides: string[][] = [];
  for (const c of results.cases) {
    for (const r of c.runs) {
      if (!r.score) continue;
      const tag = runTag(c, r, meta.runs);
      for (const it of r.score.items) {
        // Correct types and absent FALSE_POSITIVE labels are fine.
        if (it.typeCorrect === true || (it.type === 'FALSE_POSITIVE' && it.actual === 'MISSING')) continue;
        const how =
          it.actual === 'MISSING'
            ? 'MISSING'
            : `${it.actual}${it.type === 'FALSE_POSITIVE' ? ' (ACTIVE)' : ''}` +
              ` [llm ${it.llmType}, ${it.ruleId}${it.confidence !== null ? `, ${it.confidence}%` : ''}]`;
        misses.push([`  ${tag} #${it.index + 1} ${it.type} -> ${how}`, `      ${q(it.t1, 60)} | ${q(it.t2, 60)}`]);
      }
      for (const u of r.score.unmatchedActive) {
        const head = `  ${tag} ${u.finalType} [llm ${u.llmType}, ${u.ruleId}${u.confidence !== null ? `, ${u.confidence}%` : ''}] ${clip(u.topic, 50)}`;
        const quotes = [`      D1: ${q(u.t1, 110)}`, `      D2: ${q(u.t2, 110)}`];
        if (u.related.length > 0) {
          sameTopic.push([`${head}  ~ ${relatedText(u)}`, ...quotes]);
        } else {
          extras.push([head, ...quotes]);
        }
      }
      for (const o of r.score.overrides) {
        const label =
          o.label === null ? 'unlabeled' : `label ${o.label}${o.labelSource === 'negative-control' ? ' (neg ctrl)' : ` #${(o.expectedIndex ?? 0) + 1}`}`;
        overrides.push([`  ${tag} ${o.from} -> ${o.to}  ${label}  ${o.direction.toUpperCase()}  (${o.ruleId})`]);
      }
    }
  }

  const section = (title: string, entries: string[][]) => {
    out.push('');
    if (entries.length === 0) {
      out.push(`${title}: none`);
      return;
    }
    out.push(`${title} (${entries.length}):`);
    for (const e of entries.slice(0, CONSOLE_LIST_LIMIT)) out.push(...e);
    if (entries.length > CONSOLE_LIST_LIMIT) {
      out.push(`  ... ${entries.length - CONSOLE_LIST_LIMIT} more in ${meta.summaryFile}`);
    }
  };
  section('Misses and wrong types', misses);
  section('Same topic, different pair (unmatched; shares a quote or answer with a labelled item)', sameTopic);
  section('Extra active findings (unrelated to any label; did the labels miss these?)', extras);
  section('Deterministic overrides (LLM type -> final type)', overrides);

  if (multi) {
    out.push('');
    out.push(`Consistency across ${meta.runs} runs (stable items ${pct(results.aggregate.rates.stableItems)}):`);
    for (const c of results.cases) {
      for (const it of c.consistency ?? []) {
        const mark = it.consistent ? '  ' : '* ';
        out.push(`  ${mark}${c.id} #${it.index + 1} ${pad(it.type, 15)} ${it.actuals.map((a) => SHORT[a]).join(', ')}`);
      }
    }
  }

  const warnings = results.cases.flatMap((c) => c.labelWarnings.map((w) => `  ${c.id} ${w}`));
  if (warnings.length) {
    out.push('');
    out.push('Label warnings:');
    out.push(...warnings);
  }

  const errors = [
    ...meta.loadErrors.map((e) => `  ${e.file}: ${e.message}`),
    ...results.cases.flatMap((c) =>
      c.runs.filter((r) => r.error).map((r) => `  ${runTag(c, r, meta.runs)}: ${r.error!.code} ${clip(r.error!.message, 160)}`),
    ),
  ];
  if (errors.length) {
    out.push('');
    out.push('Errors:');
    out.push(...errors);
  }

  out.push('');
  out.push(`Results: ${meta.resultsFile}`);
  out.push(`Summary: ${meta.summaryFile}`);
  out.push('');
  return out.join('\n');
}

// ----------------------------------------------------------------------------
// Markdown summary
// ----------------------------------------------------------------------------

function mdEscape(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

export function formatMarkdown(results: EvalResults): string {
  const { meta, aggregate } = results;
  const c = aggregate.counts;
  const lines: string[] = [];

  lines.push(`# CrossCheck eval: ${meta.mode} (${meta.timestamp})`);
  lines.push('');
  lines.push(
    `Provider \`${meta.provider}\`, model \`${meta.modelsUsed.join(', ') || meta.model || '-'}\`, ` +
      `defense reconciler ${meta.defense ? 'on' : 'off'}, ${meta.caseCount} case(s) x ${meta.runs} run(s), ` +
      `${(meta.durationMs / 1000).toFixed(1)} s, ${meta.errorCount} error(s). Cases from \`${meta.dir}\`` +
      `${meta.filter ? ` filtered by \`${meta.filter}\`` : ''}.`,
  );
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('|---|---|');
  lines.push(`| Detection recall (DIRECT + INFERENTIAL found active, strict pair match) | ${fracPct(c.found, c.positives)} |`);
  lines.push(`| Topic-level recall (also counting a same-topic, different-pair finding) | ${fracPct(c.topicFound, c.positives)} |`);
  lines.push(`| Type accuracy on matched items (final type) | ${fracPct(c.typeCorrect, c.matched)} |`);
  lines.push(`| Type accuracy on matched items (LLM type, before rules) | ${fracPct(c.llmTypeCorrect, c.matched)} |`);
  lines.push(`| Expected FALSE_POSITIVE not active | ${fracPct(c.fpPass, c.fpItems)} |`);
  lines.push(`| Precision (active findings that match a DIRECT/INFERENTIAL label) | ${fracPct(c.activeMatchedPositive, c.active)} |`);
  lines.push(`| Unmatched active findings (strict) | ${c.unmatchedActive} |`);
  lines.push(`| ...same topic, different pair | ${c.sameTopicActive} |`);
  lines.push(`| ...extra (unrelated to any label) | ${c.unmatchedActive - c.sameTopicActive} |`);
  lines.push(`| Active duplicates of a labelled item | ${c.duplicateActive} |`);
  lines.push(
    `| Active findings in negative controls | ${c.negativeControls === 0 ? '-' : `${c.negativeControlActive} across ${c.negativeControls} case-run(s)`} |`,
  );
  lines.push(
    `| Overrides toward / away / lateral / unlabeled | ${c.overrides.toward} / ${c.overrides.away} / ${c.overrides.lateral} / ${c.overrides.unlabeled} |`,
  );
  if (aggregate.rates.stableItems !== null) {
    lines.push(`| Items with the same outcome in every run | ${pct(aggregate.rates.stableItems)} |`);
  }
  if (meta.runs > 1) {
    lines.push(
      `| Recall per run | ${aggregate.perRun.map((r) => `r${r.run}: ${fracPct(r.counts.found, r.counts.positives)}`).join(', ')} |`,
    );
  }
  lines.push('');

  lines.push('## Per case');
  lines.push('');
  lines.push('| Case | Recall | Topic recall | Type acc | LLM type acc | FP ok | Neg-ctrl active | Same topic | Extra | Overrides +/-/~/? | Errors |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const cr of results.cases) {
    const k = cr.counts;
    lines.push(
      `| ${mdEscape(cr.id)} | ${frac(k.found, k.positives)} | ${frac(k.topicFound, k.positives)} | ` +
        `${frac(k.typeCorrect, k.matched)} | ${frac(k.llmTypeCorrect, k.matched)} | ` +
        `${frac(k.fpPass, k.fpItems)} | ${cr.negativeControl ? k.negativeControlActive : '-'} | ` +
        `${k.sameTopicActive} | ${k.unmatchedActive - k.sameTopicActive} | ` +
        `${overridesCell(k)} | ${cr.runs.filter((r) => r.error).length} |`,
    );
  }
  lines.push('');

  lines.push('## Confusion matrix');
  lines.push('');
  lines.push(`| Label \\ Final | ${ACTUAL_TYPES.join(' | ')} |`);
  lines.push(`|---|${ACTUAL_TYPES.map(() => '---').join('|')}|`);
  for (const e of LABEL_TYPES) {
    lines.push(`| ${e} | ${ACTUAL_TYPES.map((a) => c.confusion[e][a]).join(' | ')} |`);
  }
  lines.push('');

  const missRows: string[] = [];
  const sameTopicRows: string[] = [];
  const extraRows: string[] = [];
  const overrideRows: string[] = [];
  for (const cr of results.cases) {
    for (const r of cr.runs) {
      if (!r.score) continue;
      const tag = runTag(cr, r, meta.runs);
      for (const it of r.score.items) {
        if (it.typeCorrect === true || (it.type === 'FALSE_POSITIVE' && it.actual === 'MISSING')) continue;
        missRows.push(
          `| ${mdEscape(tag)} | ${it.index + 1} | ${it.type} | ${it.actual} | ${it.llmType ?? '-'} | ${it.ruleId ?? '-'} | ` +
            `${mdEscape(clip(it.t1, 70))} | ${mdEscape(clip(it.t2, 70))} |`,
        );
      }
      for (const u of r.score.unmatchedActive) {
        const cells =
          `| ${mdEscape(tag)} | ${u.finalType} | ${u.llmType} | ${u.ruleId} | ${u.confidence ?? '-'} | ` +
          `${mdEscape(clip(u.t1, 110))} | ${mdEscape(clip(u.t2, 110))} |`;
        if (u.related.length > 0) sameTopicRows.push(`${cells} ${mdEscape(relatedText(u))} |`);
        else extraRows.push(cells);
      }
      for (const o of r.score.overrides) {
        overrideRows.push(
          `| ${mdEscape(tag)} | ${o.from} | ${o.to} | ${o.label ?? '-'}${o.labelSource === 'negative-control' ? ' (neg ctrl)' : ''} | ${o.direction} | ${o.ruleId} |`,
        );
      }
    }
  }

  lines.push('## Misses and wrong types');
  lines.push('');
  if (missRows.length) {
    lines.push('| Case | # | Label | Final | LLM | Rule | Deposition 1 label | Deposition 2 label |');
    lines.push('|---|---|---|---|---|---|---|---|');
    lines.push(...missRows);
  } else {
    lines.push('None.');
  }
  lines.push('');

  lines.push('## Same topic, different pair');
  lines.push('');
  if (sameTopicRows.length) {
    lines.push(
      'Active findings that match no labelled pair but share a quote, or a witness answer, with a labelled item on one side. ' +
        'Usually the witness contradicted themselves on that topic in more than one place and only one pair is labelled.',
    );
    lines.push('');
    lines.push('| Case | Final | LLM | Rule | Conf | Deposition 1 | Deposition 2 | Related label (via) |');
    lines.push('|---|---|---|---|---|---|---|---|');
    lines.push(...sameTopicRows);
  } else {
    lines.push('None.');
  }
  lines.push('');

  lines.push('## Extra active findings');
  lines.push('');
  if (extraRows.length) {
    lines.push('Active findings unrelated to any labelled item. Judge whether the labels missed these.');
    lines.push('');
    lines.push('| Case | Final | LLM | Rule | Conf | Deposition 1 | Deposition 2 |');
    lines.push('|---|---|---|---|---|---|---|');
    lines.push(...extraRows);
  } else {
    lines.push('None.');
  }
  lines.push('');

  lines.push('## Deterministic overrides');
  lines.push('');
  if (overrideRows.length) {
    lines.push('| Case | LLM type | Final type | Label | Direction | Rule |');
    lines.push('|---|---|---|---|---|---|');
    lines.push(...overrideRows);
  } else {
    lines.push('None.');
  }
  lines.push('');

  if (meta.runs > 1) {
    lines.push('## Consistency across runs');
    lines.push('');
    lines.push('| Case | # | Label | Outcomes | Stable |');
    lines.push('|---|---|---|---|---|');
    for (const cr of results.cases) {
      for (const it of cr.consistency ?? []) {
        lines.push(`| ${mdEscape(cr.id)} | ${it.index + 1} | ${it.type} | ${it.actuals.join(', ')} | ${it.consistent ? 'yes' : 'no'} |`);
      }
    }
    lines.push('');
  }

  const warnings = results.cases.flatMap((cr) => cr.labelWarnings.map((w) => `- ${cr.id}: ${mdEscape(w)}`));
  if (warnings.length) {
    lines.push('## Label warnings');
    lines.push('');
    lines.push(...warnings);
    lines.push('');
  }

  const errors = [
    ...meta.loadErrors.map((e) => `- ${e.file}: ${mdEscape(e.message)}`),
    ...results.cases.flatMap((cr) =>
      cr.runs.filter((r) => r.error).map((r) => `- ${runTag(cr, r, meta.runs)}: ${r.error!.code} ${mdEscape(r.error!.message)}`),
    ),
  ];
  if (errors.length) {
    lines.push('## Errors');
    lines.push('');
    lines.push(...errors);
    lines.push('');
  }

  return lines.join('\n');
}
