import type { ConfidenceBreakdownResult, ScoreAdjustment } from '@/engine/types';
import { formatPoints } from '@/lib/format';

export interface Ledger {
  startingPoint: number;
  startingReason: string;
  adjustments: ScoreAdjustment[];
  rawTotal: number;
  /** Present only when the raw total fell outside the allowed range and was moved into it. */
  limit: { min: number; max: number; reason: string } | null;
  finalScore: number;
}

/**
 * Reads the confidence breakdown into receipt form. Returns null if the
 * breakdown is missing its line items (for example, a report produced by an
 * older engine), so the UI can fall back to showing just the final score.
 */
export function readLedger(c: ConfidenceBreakdownResult): Ledger | null {
  const candidate = c as Partial<ConfidenceBreakdownResult>;
  if (typeof candidate.startingPoint !== 'number' || !Array.isArray(candidate.adjustments)) {
    return null;
  }
  const adjustments = candidate.adjustments.filter(
    (a): a is ScoreAdjustment => !!a && typeof a.points === 'number' && typeof a.label === 'string',
  );
  const rawTotal =
    typeof candidate.rawTotal === 'number'
      ? candidate.rawTotal
      : candidate.startingPoint + adjustments.reduce((sum, a) => sum + a.points, 0);
  const range = candidate.range;
  const outside = !!range && (rawTotal < range.min || rawTotal > range.max);

  return {
    startingPoint: candidate.startingPoint,
    startingReason: candidate.startingReason ?? '',
    adjustments,
    rawTotal,
    limit: outside && range ? { min: range.min, max: range.max, reason: range.reason } : null,
    finalScore: c.finalScore,
  };
}

/** Plain-text receipt lines, used by "Copy as text". */
export function ledgerToText(ledger: Ledger, indent = ''): string[] {
  const lines: string[] = [];
  lines.push(
    `${indent}Starting point: ${ledger.startingPoint}${ledger.startingReason ? ` (${ledger.startingReason})` : ''}`,
  );
  for (const a of ledger.adjustments) {
    lines.push(`${indent}${formatPoints(a.points)}  ${a.label}${a.detail ? `: ${a.detail}` : ''}`);
  }
  lines.push(`${indent}Total: ${ledger.rawTotal}`);
  if (ledger.limit) {
    lines.push(
      `${indent}Kept within ${ledger.limit.min}–${ledger.limit.max}: ${ledger.limit.reason} Final: ${ledger.finalScore}`,
    );
  }
  return lines;
}
