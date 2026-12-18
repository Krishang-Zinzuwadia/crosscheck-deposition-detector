import type {
  AnalysisReport,
  AnalyzedFinding,
  ContradictionType,
  DefenseRebuttal,
  HealthResponse,
  ImpeachmentStrength,
  ParsedTranscript,
  QuoteGroundingResult,
} from '@/engine/types';

// ---------------------------------------------------------------------------
// Plain-English labels. Nothing in the UI should show an engine enum directly.
// ---------------------------------------------------------------------------

export const TYPE_LABEL: Record<ContradictionType, string> = {
  DIRECT: 'Direct contradiction',
  INFERENTIAL: 'Inferential contradiction',
  FALSE_POSITIVE: 'Not a contradiction',
};

export const TYPE_MEANING: Record<ContradictionType, string> = {
  DIRECT: 'The two answers cannot both be true as stated.',
  INFERENTIAL: 'The answers conflict once you accept one everyday assumption.',
  FALSE_POSITIVE: 'It looked like a change in the testimony, but it is not one.',
};

export const STRENGTH_LABEL: Record<ImpeachmentStrength, string> = {
  HIGH: 'Strong',
  MEDIUM: 'Usable',
  LOW: 'Weak',
};

/** The classic three-step impeachment with a prior inconsistent statement. */
export const CROSS_EXAM_STEPS = [
  {
    key: 'commit',
    label: 'Commit',
    note: 'Have the witness confirm the testimony you are about to impeach.',
  },
  {
    key: 'credit',
    label: 'Credit',
    note: 'Establish that the prior statement was given under oath, with care.',
  },
  {
    key: 'confront',
    label: 'Confront',
    note: 'Read the prior statement and have the witness admit saying it.',
  },
] as const;

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/**
 * The finding's reason without a leading "Direct:" / "Inferential:" label,
 * since the card already shows the type.
 */
export function plainReason(reason: string): string {
  const stripped = reason.replace(
    /^\s*(direct|inferential|not a contradiction|false positive|dismissed)\s*:\s*/i,
    '',
  );
  return capitalize(stripped.trim());
}

/** The rationale sentence without a leading "Strong:" etc., which the UI shows in bold. */
export function plainRationale(rationale: string): string {
  return capitalize(rationale.replace(/^\s*(strong|usable|weak)\s*[:.\u2014\u2013-]\s*/i, '').trim());
}

/**
 * The everyday assumption an inferential finding depends on, unless the
 * reason sentence already spells it out.
 */
export function bridgingAssumption(finding: AnalyzedFinding): string | null {
  if (finding.finalType !== 'INFERENTIAL') return null;
  const bridge = finding.inferenceChain?.bridgingAssumption?.trim();
  if (!bridge) return null;
  const probe = bridge.slice(0, 48).toLowerCase();
  return finding.classification.reason.toLowerCase().includes(probe) ? null : bridge;
}

/** Signed points for the score ledger, using a true minus sign. */
export function formatPoints(points: number): string {
  if (points > 0) return `+${points}`;
  if (points < 0) return `−${Math.abs(points)}`;
  return '0';
}

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

/** "Page 14, line 7", "Page 14, lines 6–9", or "Line 19" for unpaginated text. */
export function formatCitation(g: QuoteGroundingResult): string {
  if (g.matchType === 'UNGROUNDED' || g.questionLeakage || g.transcriptSwap) {
    return 'Not found word for word in this transcript';
  }
  if (g.pageStart !== null) {
    if (g.pageEnd !== null && g.pageEnd !== g.pageStart) {
      return `Page ${g.pageStart}, line ${g.lineStart} to page ${g.pageEnd}, line ${g.lineEnd}`;
    }
    return g.lineStart === g.lineEnd
      ? `Page ${g.pageStart}, line ${g.lineStart}`
      : `Page ${g.pageStart}, lines ${g.lineStart}–${g.lineEnd}`;
  }
  return g.lineStart === g.lineEnd ? `Line ${g.lineStart}` : `Lines ${g.lineStart}–${g.lineEnd}`;
}

export function isLocated(g: QuoteGroundingResult): boolean {
  return (
    g.matchType !== 'UNGROUNDED' &&
    !g.questionLeakage &&
    !g.transcriptSwap &&
    g.charEnd > g.charStart
  );
}

export function depositionDate(t: ParsedTranscript): string {
  return t.metadata.depositionDate ?? 'date not stated';
}

/**
 * The parser sometimes keeps the rest of a title line with the name
 * ("Dana Whitfield, taken June 2, 2024"). Keep only the name.
 */
export function cleanWitnessName(name: string | null | undefined): string | null {
  if (!name) return null;
  const cleaned = name
    .split(/\s*(?:,|\s[\u2014\u2013-]\s|\(|\btaken\b|\bon\s+(?=[A-Z][a-z]+\s+\d)|\bdated\b)/)[0]
    .trim();
  return cleaned || null;
}

export function witnessName(report: AnalysisReport, fallback?: string | null): string {
  return (
    cleanWitnessName(report.transcript1.metadata.witnessName) ??
    cleanWitnessName(report.transcript2.metadata.witnessName) ??
    fallback ??
    'Unnamed witness'
  );
}

// ---------------------------------------------------------------------------
// Summary sentence
// ---------------------------------------------------------------------------

export function summarizeFindings(active: AnalyzedFinding[], dismissedCount: number): string {
  const direct = active.filter((f) => f.finalType === 'DIRECT').length;
  const inferential = active.filter((f) => f.finalType === 'INFERENTIAL').length;
  const contradictions = direct + inferential;
  // Items CrossCheck dismissed that the reviewer brought back are listed with
  // the findings but are not counted as contradictions.
  const restored = active.length - contradictions;

  const sentences: string[] = [];
  if (contradictions === 0) {
    sentences.push('No contradictions found.');
  } else {
    sentences.push(
      direct > 0 && inferential > 0
        ? `${plural(contradictions, 'contradiction')}: ${direct} direct, ${inferential} inferential.`
        : `${plural(contradictions, `${direct > 0 ? 'direct' : 'inferential'} contradiction`)}.`,
    );
  }
  if (restored > 0) {
    sentences.push(`${plural(restored, 'dismissed item')} restored for review.`);
  }
  if (dismissedCount > 0) {
    sentences.push(`${plural(dismissedCount, 'apparent contradiction')} checked and dismissed.`);
  }
  return sentences.join(' ');
}

// ---------------------------------------------------------------------------
// Which engine ran, or will run
// ---------------------------------------------------------------------------

export interface SessionKeys {
  anthropicKey: string;
  openAiKey: string;
}

export interface PlannedEngine {
  kind: 'claude' | 'openai' | 'offline';
  provider: 'auto' | 'anthropic' | 'openai';
  model: string | null;
  usesSessionKey: boolean;
}

/**
 * Mirrors the server's provider choice: a key entered for this session wins,
 * then Claude if the server has an Anthropic key, then OpenAI, else offline.
 */
export function plannedEngine(health: HealthResponse | null, keys: SessionKeys): PlannedEngine {
  if (keys.anthropicKey.trim()) {
    return {
      kind: 'claude',
      provider: 'anthropic',
      model: health?.defaultAnthropicModel ?? null,
      usesSessionKey: true,
    };
  }
  if (keys.openAiKey.trim()) {
    return {
      kind: 'openai',
      provider: 'openai',
      model: health?.defaultOpenAiModel ?? null,
      usesSessionKey: true,
    };
  }
  if (health?.hasAnthropicKey) {
    return { kind: 'claude', provider: 'auto', model: health.defaultAnthropicModel, usesSessionKey: false };
  }
  if (health?.hasOpenAiKey) {
    return { kind: 'openai', provider: 'auto', model: health.defaultOpenAiModel, usesSessionKey: false };
  }
  return { kind: 'offline', provider: 'auto', model: null, usesSessionKey: false };
}

/** The AI provider by name. Model ids are kept out of the screens; see provenanceNote. */
export function engineName(kind: 'claude' | 'openai'): string {
  return kind === 'claude' ? 'Claude' : 'OpenAI';
}

export type ReportEngineKind = 'claude' | 'openai' | 'example' | 'offline';

export function reportEngine(report: AnalysisReport): { kind: ReportEngineKind; label: string } {
  switch (report.audit.executionMode) {
    case 'live_claude':
      return { kind: 'claude', label: `Analysed with ${engineName('claude')}` };
    case 'live_openai':
      return { kind: 'openai', label: `Analysed with ${engineName('openai')}` };
    case 'deterministic_replay':
      return { kind: 'example', label: 'Example: saved analysis' };
    case 'local_heuristic':
    default:
      return { kind: 'offline', label: 'Offline check only, no AI' };
  }
}

/**
 * The small print at the end of a printed or copied report: which AI model
 * produced the analysis, for the file. Null when no model was used.
 */
export function provenanceNote(report: AnalysisReport): string | null {
  const model = report.audit.modelUsed?.trim();
  if (!model) return null;
  return report.audit.executionMode === 'deterministic_replay'
    ? `Saved example analysis, originally produced with AI model ${model}.`
    : `AI model used: ${model}.`;
}

// ---------------------------------------------------------------------------
// Opposing counsel's view of a finding
// ---------------------------------------------------------------------------

export interface RebuttalCopy {
  /** True when the review found an innocent explanation opposing counsel may argue. */
  reconcilable: boolean;
  heading: string;
  /** A plain sentence that frames the text, or null when the heading says enough. */
  intro: string | null;
  /** Shown before the review's text, or null to show the text on its own as the argument. */
  textLabel: string | null;
  tipLabel: string;
}

/**
 * How to present a finding's defense review. When it is reconcilable, its
 * text is the argument opposing counsel may make. When it is not, the review
 * found no innocent explanation, and its text explains why; presenting it as
 * an argument for the witness would get it backwards.
 */
export function rebuttalCopy(rebuttal: Pick<DefenseRebuttal, 'reconcilable'>): RebuttalCopy {
  if (rebuttal.reconcilable === false) {
    return {
      reconcilable: false,
      heading: 'Opposing counsel’s review: no innocent explanation found',
      intro:
        'CrossCheck looked at this from the witness’s side, as opposing counsel would, and found no honest reading in which both answers are true.',
      textLabel: 'Reasoning',
      tipLabel: 'How to use it',
    };
  }
  return {
    reconcilable: true,
    heading: 'What opposing counsel may say',
    intro: null,
    textLabel: null,
    tipLabel: 'How to respond',
  };
}

export function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
