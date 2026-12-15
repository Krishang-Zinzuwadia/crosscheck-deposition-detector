'use client';

import {
  CheckCircle,
  Clock,
  Gavel,
  MathOperations,
  ShieldCheck,
  ShieldWarning,
  SlidersHorizontal,
  Sparkle,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type {
  AnalyzedFinding,
  ConfidenceFactor,
  ImpeachmentStrength,
  IntervalDomain,
  ParsedInterval,
} from '@/engine/types';
import { cn } from '@/lib/cn';

export interface ConfidenceBreakdownProps {
  finding: AnalyzedFinding;
}

const FACTOR_DISPLAY_TITLES: Record<ConfidenceFactor['key'], string> = {
  grounding: 'Quote Grounding',
  commitment: 'Commitment & Hedging',
  opposition: 'Logical Opposition',
  scope: 'Topic & Scope',
  directness: 'Inference Directness',
  precision: 'Temporal & Quant Precision',
};

function formatClockMinutes(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const meridiem = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${mins.toString().padStart(2, '0')} ${meridiem}`;
}

function formatNumberCompact(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Math.abs(value - Math.round(value)) < 0.001) {
    return Math.round(value).toLocaleString('en-US');
  }
  return Number(value.toFixed(1)).toLocaleString('en-US');
}

function formatIntervalBound(
  value: number,
  domain: Exclude<IntervalDomain, 'NONE'>,
  unit: string,
): string {
  switch (domain) {
    case 'TIME':
      return formatClockMinutes(value);
    case 'CURRENCY':
      return `$${formatNumberCompact(value)}`;
    case 'PERCENTAGE':
      return `${formatNumberCompact(value)}%`;
    case 'DURATION':
      return `${formatNumberCompact(value)} ${unit}`.trim();
    case 'COUNT':
      return `${formatNumberCompact(value)}${unit ? ` ${unit}` : ''}`;
    case 'DATE_ORDER':
      return `${formatNumberCompact(value)}${unit ? ` ${unit}` : ''}`;
  }
}

function formatParsedIntervalRange(interval: ParsedInterval): string {
  const minText = formatIntervalBound(interval.min, interval.domain, interval.unit);
  const maxText = formatIntervalBound(interval.max, interval.domain, interval.unit);
  if (Math.abs(interval.min - interval.max) < 0.001) {
    return minText;
  }
  return `[${minText} – ${maxText}]`;
}

function formatToleranceLabel(interval: ParsedInterval): string {
  if (interval.toleranceApplied <= 0) {
    return interval.isExact ? '±0 (exact)' : '±0';
  }
  if (interval.domain === 'CURRENCY') {
    return `±$${formatNumberCompact(interval.toleranceApplied)}`;
  }
  if (interval.domain === 'PERCENTAGE') {
    return `±${formatNumberCompact(interval.toleranceApplied)}%`;
  }
  const unitSuffix = interval.unit ? ` ${interval.unit}` : '';
  return `±${formatNumberCompact(interval.toleranceApplied)}${unitSuffix}`;
}

function resolveStrengthStyle(strength: ImpeachmentStrength): {
  label: string;
  className: string;
} {
  switch (strength) {
    case 'HIGH':
      return {
        label: 'HIGH IMPEACHMENT',
        className:
          'border-[#34D399]/35 bg-[#10B981]/[0.12] text-[#6EE7B7]',
      };
    case 'MEDIUM':
      return {
        label: 'MEDIUM IMPEACHMENT',
        className:
          'border-[#F59E0B]/35 bg-[#F59E0B]/[0.12] text-[#FCD34D]',
      };
    case 'LOW':
      return {
        label: 'LOW IMPEACHMENT',
        className:
          'border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] text-[#CBD5E1]',
      };
  }
}

function resolveScoreBadgeTone(finding: AnalyzedFinding): string {
  if (finding.finalType === 'FALSE_POSITIVE') {
    return 'border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] text-[#CBD5E1]';
  }
  if (finding.finalType === 'DIRECT') {
    return 'border-[#EF4444]/40 bg-[#EF4444]/[0.12] text-[#FCA5A5]';
  }
  return 'border-[#F59E0B]/40 bg-[#F59E0B]/[0.12] text-[#FDE68A]';
}

function resolveMeterFill(factor: ConfidenceFactor, isFalsePositive: boolean): string {
  if (isFalsePositive) {
    return 'from-[#475569] to-[#94A3B8]';
  }
  if (factor.rawScore >= 0.85) {
    return 'from-[#B5924E] via-[#D6B26E] to-[#EED297]';
  }
  if (factor.rawScore >= 0.6) {
    return 'from-[#D97706] to-[#FBBF24]';
  }
  if (factor.rawScore >= 0.35) {
    return 'from-[#EA580C] to-[#FB923C]';
  }
  return 'from-[#B91C1C] to-[#F87171]';
}

function buildEnrichedEvidenceTags(
  factor: ConfidenceFactor,
  finding: AnalyzedFinding,
): Array<{ text: string; tone: 'gold' | 'amber' | 'crimson' | 'emerald' | 'neutral' }> {
  const seen = new Set<string>();
  const tags: Array<{
    text: string;
    tone: 'gold' | 'amber' | 'crimson' | 'emerald' | 'neutral';
  }> = [];

  const pushTag = (
    text: string,
    tone: 'gold' | 'amber' | 'crimson' | 'emerald' | 'neutral' = 'neutral',
  ) => {
    const normalized = text.trim();
    if (!normalized) return;
    const key = normalized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    tags.push({ text: normalized, tone });
  };

  for (const rawTag of factor.evidenceTags) {
    const lower = rawTag.toLowerCase();
    let tone: 'gold' | 'amber' | 'crimson' | 'emerald' | 'neutral' = 'neutral';
    if (lower.includes('leakage') || lower.includes('swap') || lower.includes('ungrounded')) {
      tone = 'crimson';
    } else if (lower.includes('absolutist') || lower.includes('exact') || lower.includes('0 bridging')) {
      tone = 'gold';
    } else if (lower.includes('hedge') || lower.includes('scope shift') || lower.includes('1 bridging')) {
      tone = 'amber';
    } else if (lower.includes('polarity inversion') || lower.includes('disjoint')) {
      tone = 'emerald';
    }
    pushTag(rawTag, tone);
  }

  if (factor.key === 'commitment') {
    const allMarkers = [...finding.t1Hedging.markers, ...finding.t2Hedging.markers];
    const absolutists = Array.from(
      new Set(
        allMarkers
          .filter((m) => m.category === 'ABSOLUTIST')
          .map((m) => m.text.trim()),
      ),
    ).slice(0, 3);
    const hedges = Array.from(
      new Set(
        allMarkers
          .filter((m) => m.category !== 'ABSOLUTIST')
          .map((m) => m.text.trim()),
      ),
    ).slice(0, 3);

    if (absolutists.length > 0) {
      pushTag(`Absolutists: "${absolutists.join('", "')}"`, 'gold');
    }
    if (hedges.length > 0) {
      pushTag(`Hedges: "${hedges.join('", "')}"`, 'amber');
    }
  }

  if (factor.key === 'opposition' && finding.polarity.matchedAntonymPairs.length > 1) {
    for (const pair of finding.polarity.matchedAntonymPairs.slice(1, 3)) {
      pushTag(`${pair.domain}: "${pair.term1}" vs "${pair.term2}"`, 'emerald');
    }
  }

  if (
    factor.key === 'precision' &&
    finding.intervalComparison.domain !== 'NONE' &&
    finding.intervalComparison.overlaps === false
  ) {
    pushTag(
      `Midpoint delta: ${formatNumberCompact(finding.intervalComparison.midpointDelta)} ${finding.intervalComparison.unit}`.trim(),
      'gold',
    );
  }

  return tags;
}

const TAG_TONE_CLASSES: Record<'gold' | 'amber' | 'crimson' | 'emerald' | 'neutral', string> = {
  gold: 'border-[#D6B26E]/30 bg-[#D6B26E]/[0.09] text-[#E5C585]',
  amber: 'border-[#F59E0B]/30 bg-[#F59E0B]/[0.09] text-[#FCD34D]',
  crimson: 'border-[#EF4444]/35 bg-[#EF4444]/[0.10] text-[#FCA5A5]',
  emerald: 'border-[#34D399]/30 bg-[#10B981]/[0.09] text-[#6EE7B7]',
  neutral: 'border-white/[0.08] bg-white/[0.03] text-[#9BA4B5]',
};

export function ConfidenceBreakdown({ finding }: ConfidenceBreakdownProps) {
  const { confidence, intervalComparison } = finding;
  const isFalsePositive = finding.finalType === 'FALSE_POSITIVE';
  const strengthMeta = resolveStrengthStyle(confidence.impeachmentStrength);
  const factorSum = confidence.factors.reduce((acc, f) => acc + f.weightedPoints, 0);

  return (
    <div className="space-y-3.5 rounded-xl border border-white/[0.07] bg-[#090C12]/90 p-3.5 sm:p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      {/* Crisp Zero-LLM-Score Determinism Banner */}
      <div className="rounded-xl border border-[#D6B26E]/25 bg-gradient-to-r from-[#141925]/95 via-[#0E131D]/95 to-[#121723]/95 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D6B26E]/35 bg-[#D6B26E]/[0.12] text-[#D6B26E]">
              <ShieldCheck size={16} weight="duotone" />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#E5C585]">
                100% Deterministic Engine · Zero LLM Score Pass-Through
              </p>
              <p className="mt-0.5 text-[11.5px] text-[#8B95A9]">
                Weighted 6-factor symbolic scoring with auditable guardrails &amp; [5–98%] epistemic bounds
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.08em]',
                strengthMeta.className,
              )}
            >
              <Gavel size={12} weight="duotone" />
              <span>{strengthMeta.label}</span>
            </span>
            <span
              className={cn(
                'inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-[16px] font-semibold leading-none tabular-nums',
                resolveScoreBadgeTone(finding),
              )}
            >
              {confidence.finalScore}%
            </span>
          </div>
        </div>

        {/* Impeachment Rationale */}
        <div className="mt-2.5 flex items-start gap-2 border-t border-white/[0.06] pt-2.5 text-[12px] leading-relaxed text-[#CBD5E1]">
          <Sparkle size={14} weight="duotone" className="mt-0.5 shrink-0 text-[#D6B26E]" />
          <p>{confidence.impeachmentRationale}</p>
        </div>
      </div>

      {/* Interval Math Callout Card when domain !== 'NONE' */}
      {intervalComparison.domain !== 'NONE' && (
        <div
          className={cn(
            'rounded-xl border p-3',
            intervalComparison.overlaps === false
              ? 'border-[#F59E0B]/30 bg-[#F59E0B]/[0.05]'
              : 'border-[#94A3B8]/25 bg-[#0E131D]/90',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock
                size={15}
                weight="duotone"
                className={
                  intervalComparison.overlaps === false ? 'text-[#FBBF24]' : 'text-[#94A3B8]'
                }
              />
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#EDE9DF]">
                Interval Math Proof · {intervalComparison.domain}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {intervalComparison.overlaps === false ? (
                <span className="inline-flex items-center gap-1 rounded border border-[#EF4444]/35 bg-[#EF4444]/[0.12] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FCA5A5]">
                  DISJOINT · GAP {formatNumberCompact(intervalComparison.gapValue)}{' '}
                  {intervalComparison.unit}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-[#34D399]/30 bg-[#10B981]/[0.10] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#6EE7B7]">
                  OVERLAPPING INTERVALS
                </span>
              )}
              <span className="font-mono text-[10.5px] text-[#9BA4B5] tabular-nums">
                Severity {Math.round(intervalComparison.severityScore * 100)}%
              </span>
            </div>
          </div>

          {(intervalComparison.t1Parsed || intervalComparison.t2Parsed) && (
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {intervalComparison.t1Parsed && (
                <div className="rounded-lg border border-white/[0.06] bg-[#090C12]/80 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#667085]">
                      Dep 1 Parsed
                    </span>
                    <span className="font-mono text-[10px] text-[#9BA4B5]">
                      {formatToleranceLabel(intervalComparison.t1Parsed)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[12px] font-medium text-[#EDE9DF] tabular-nums">
                    {formatParsedIntervalRange(intervalComparison.t1Parsed)}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[#7D879B]">
                    &ldquo;{intervalComparison.t1Parsed.rawText}&rdquo;
                    {intervalComparison.t1Parsed.isHedged ? ' · hedged' : ''}
                  </p>
                </div>
              )}

              {intervalComparison.t2Parsed && (
                <div className="rounded-lg border border-white/[0.06] bg-[#090C12]/80 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#667085]">
                      Dep 2 Parsed
                    </span>
                    <span className="font-mono text-[10px] text-[#9BA4B5]">
                      {formatToleranceLabel(intervalComparison.t2Parsed)}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[12px] font-medium text-[#EDE9DF] tabular-nums">
                    {formatParsedIntervalRange(intervalComparison.t2Parsed)}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[#7D879B]">
                    &ldquo;{intervalComparison.t2Parsed.rawText}&rdquo;
                    {intervalComparison.t2Parsed.isHedged ? ' · hedged' : ''}
                  </p>
                </div>
              )}
            </div>
          )}

          <p className="mt-2 text-[11.5px] leading-relaxed text-[#CBD5E1]">
            {intervalComparison.summary}
          </p>
        </div>
      )}

      {/* 6 Deterministic Weighted Signal Meters */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#7D879B]">
            <SlidersHorizontal size={12} weight="duotone" className="text-[#D6B26E]" />
            <span>6 Deterministic Scoring Signals</span>
          </span>
          <span className="font-mono text-[10px] text-[#667085] tabular-nums">
            Weighted Sum / 100 pts
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {confidence.factors.map((factor, idx) => {
            const pctWidth = Math.max(0, Math.min(100, Math.round(factor.rawScore * 100)));
            const displayTitle = FACTOR_DISPLAY_TITLES[factor.key] ?? factor.label;
            const enrichedTags = buildEnrichedEvidenceTags(factor, finding);

            return (
              <div
                key={factor.key}
                className="rounded-lg border border-white/[0.06] bg-[#0D111A]/85 p-2.5 transition-colors hover:border-white/[0.11]"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[12.5px] font-medium text-[#EDE9DF]">
                      {displayTitle}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#667085] tabular-nums">
                      ({pctWidth}%)
                    </span>
                  </div>
                  <div className="shrink-0 font-mono text-[12px] tabular-nums">
                    <span className="font-semibold text-[#EDE9DF]">
                      {factor.weightedPoints.toFixed(1)}
                    </span>
                    <span className="text-[#667085]"> / {factor.weight}</span>
                  </div>
                </div>

                {/* Animated Progress Track */}
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pctWidth}%` }}
                    transition={{
                      duration: 0.55,
                      delay: idx * 0.045,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={cn(
                      'h-full rounded-full bg-gradient-to-r',
                      resolveMeterFill(factor, isFalsePositive),
                    )}
                  />
                </div>

                {/* Factor Explanation */}
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#9BA4B5]">
                  {factor.explanation}
                </p>

                {/* Crisp Evidence Pill Tags */}
                {enrichedTags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {enrichedTags.map((tag) => (
                      <span
                        key={tag.text}
                        className={cn(
                          'inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px]',
                          TAG_TONE_CLASSES[tag.tone],
                        )}
                      >
                        {tag.text}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Arithmetic Proof Footer */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0B0F17] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#D6B26E]">
            <MathOperations size={14} weight="duotone" />
            <span>Arithmetic Proof Ledger</span>
          </span>
          <span className="font-mono text-[11px] text-[#9BA4B5] tabular-nums">
            {confidence.factors.map((f) => f.weightedPoints.toFixed(1)).join(' + ')} ={' '}
            <strong className="text-[#EDE9DF]">{factorSum.toFixed(1)}</strong>
          </span>
        </div>

        {/* Guardrails List */}
        <div className="mt-2.5 space-y-1.5">
          {confidence.guardrailsApplied.length === 0 ? (
            <div className="flex items-center gap-2 text-[11.5px] text-[#8B95A9]">
              <CheckCircle size={14} weight="duotone" className="shrink-0 text-[#34D399]" />
              <span>
                No guardrails triggered; base sum rounded directly within global [5–98%] epistemic bounds.
              </span>
            </div>
          ) : (
            confidence.guardrailsApplied.map((guardrail) => (
              <div
                key={guardrail.id}
                className="rounded-lg border border-[#F59E0B]/25 bg-[#F59E0B]/[0.06] px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-[#FCD34D]">
                    <ShieldWarning size={13} weight="duotone" />
                    <span>{guardrail.id}</span>
                    <span className="font-normal text-[#9BA4B5]">· {guardrail.label}</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#FDE68A] tabular-nums">
                    {guardrail.beforeScore.toFixed(1)} → {guardrail.afterScore.toFixed(1)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#CBD5E1]">
                  {guardrail.reason}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Final Equation Summary */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 font-mono text-[11.5px] tabular-nums">
          <div className="flex flex-wrap items-center gap-2 text-[#9BA4B5]">
            <span>
              Base Sum:{' '}
              <strong className="text-[#EDE9DF]">{confidence.baseScore.toFixed(1)}</strong>
            </span>
            <span className="text-[#4B556B]">→</span>
            <span>
              Guardrails:{' '}
              <strong className="text-[#EDE9DF]">
                {confidence.guardrailsApplied.length === 0
                  ? 'None'
                  : `${confidence.guardrailsApplied.length} applied`}
              </strong>
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-md border border-[#D6B26E]/35 bg-[#D6B26E]/[0.12] px-2.5 py-1 text-[#F3D79B]">
            <span className="text-[10px] uppercase tracking-[0.08em] text-[#D6B26E]">
              Final Score
            </span>
            <span className="text-[13px] font-bold">{confidence.finalScore}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
