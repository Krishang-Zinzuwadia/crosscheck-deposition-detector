'use client';

import { useEffect, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowClockwise,
  ArrowRight,
  CalendarBlank,
  CheckCircle,
  FunnelSimple,
  GitBranch,
  Info,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  WarningOctagon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type { AnalysisReport, SampleCase } from '@/engine/types';
import { cn } from '@/lib/cn';

export type SummaryFilterMode = 'ALL' | 'DIRECT' | 'INFERENTIAL';

export interface CaseSummaryBarProps {
  report: AnalysisReport | null;
  activeCase?: SampleCase | null;
  activeFilter: SummaryFilterMode;
  isAnalyzing: boolean;
  /** Optional externally driven pipeline stage (1..3); auto-progresses if omitted. */
  analysisStage?: 1 | 2 | 3;
  onFilterChange: (filter: SummaryFilterMode) => void;
  onJumpToSuppressed: () => void;
  onReAnalyze: () => void;
  onInspectConfidence?: () => void;
}

const PIPELINE_STAGES: Array<{
  step: 1 | 2 | 3;
  label: string;
  detail: string;
}> = [
  {
    step: 1,
    label: '1. Parsing Q&A & Line Spans',
    detail: 'Isolating objections & mapping verbatim offsets',
  },
  {
    step: 2,
    label: '2. Semantic Extraction & Defense Reconciler',
    detail: 'Surfacing candidates & adversarial rebuttals',
  },
  {
    step: 3,
    label: '3. Symbolic Verification & 6-Factor Scoring',
    detail: 'Deterministic grounding, intervals & guardrails',
  },
];

const SIX_FACTORS_SUMMARY = [
  { label: 'Quote Grounding', pts: '20pt' },
  { label: 'Commitment & Hedging', pts: '22pt' },
  { label: 'Logical Opposition', pts: '25pt' },
  { label: 'Topic & Scope Alignment', pts: '15pt' },
  { label: 'Directness', pts: '10pt' },
  { label: 'Temporal / Quant Precision', pts: '8pt' },
] as const;

export function CaseSummaryBar({
  report,
  activeCase = null,
  activeFilter,
  isAnalyzing,
  analysisStage,
  onFilterChange,
  onJumpToSuppressed,
  onReAnalyze,
  onInspectConfidence,
}: CaseSummaryBarProps) {
  const [autoStage, setAutoStage] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    if (!isAnalyzing) {
      setAutoStage(1);
      return;
    }

    setAutoStage(1);
    const t1 = window.setTimeout(() => setAutoStage(2), 450);
    const t2 = window.setTimeout(() => setAutoStage(3), 1350);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isAnalyzing]);

  const currentStage = analysisStage ?? autoStage;

  const witnessName =
    report?.transcript1.metadata.witnessName ??
    report?.transcript2.metadata.witnessName ??
    activeCase?.witnessName ??
    'Custom Deponent';

  const caseTitle = activeCase?.shortTitle ?? report?.transcript1.metadata.caseCaption ?? 'Deposition Comparison';
  const caseNumber = activeCase?.caseNumber ?? null;
  const category = activeCase?.category ?? 'Custom Analysis';

  const dep1Date = report?.transcript1.metadata.depositionDate ?? 'Deposition 1';
  const dep2Date = report?.transcript2.metadata.depositionDate ?? 'Deposition 2';
  const elapsedSpan = report?.audit.elapsedBetweenDepositions ?? null;

  const directCount = report?.audit.directCount ?? 0;
  const inferentialCount = report?.audit.inferentialCount ?? 0;
  const suppressedCount = report?.audit.suppressedCount ?? 0;
  const avgConfidence = report?.audit.averageActiveConfidence ?? null;
  const defenseReconcilerActive = report?.audit.defenseReconcilerUsed ?? false;
  const durationMs = report?.audit.durationMs ?? null;

  const handleToggleFilter = (target: 'DIRECT' | 'INFERENTIAL') => {
    onFilterChange(activeFilter === target ? 'ALL' : target);
  };

  return (
    <Tooltip.Provider delayDuration={180}>
      <section
        data-no-print="true"
        aria-label="Case summary and impeachment metrics"
        className="no-print mx-auto w-full max-w-[1680px] px-4 pt-5 pb-3 sm:px-6"
      >
        <div className="obsidian-card relative overflow-hidden rounded-2xl p-4 sm:p-5">
          {/* Ultra-subtle top champagne ambient hairline */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#D6B26E]/35 to-transparent"
          />

          {/* Top Editorial Witness Banner */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              {/* Eyebrow: Case Number + Category */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#D6B26E]">
                  {caseTitle}
                </span>
                {caseNumber && (
                  <>
                    <span className="text-[#3C465C]">/</span>
                    <span className="font-mono text-[11px] text-[#9BA4B5] tabular-nums">
                      {caseNumber}
                    </span>
                  </>
                )}
                <span className="hidden rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[#8B95A9] sm:inline-block">
                  {category}
                </span>
              </div>

              {/* Witness Serif Title + Defense Reconciler Pill */}
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-serif text-[24px] sm:text-[28px] font-medium leading-tight tracking-[-0.015em] text-[#EDE9DF]">
                  {witnessName}
                </h1>

                {defenseReconcilerActive && (
                  <Tooltip.Root>
                    <Tooltip.Trigger asChild>
                      <span className="inline-flex cursor-default items-center gap-1.5 rounded-full border border-[#34D399]/25 bg-[#10B981]/[0.09] px-2.5 py-0.5 text-[11px] font-medium text-[#6EE7B7]">
                        <ShieldCheck size={13} weight="duotone" className="text-[#34D399]" />
                        <span>Defense Reconciler Active</span>
                      </span>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        side="top"
                        sideOffset={6}
                        className="z-50 max-w-[280px] rounded-lg border border-[#222A3C] bg-[#0D111A]/95 px-3 py-2 text-[11.5px] leading-relaxed text-[#CBD5E1] shadow-2xl"
                      >
                        Adversarial defense pass evaluated every candidate for innocent
                        reconciliation, approximation tolerance, and scope shifts prior to
                        impeachment scoring.
                        <Tooltip.Arrow className="fill-[#222A3C]" />
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                )}
              </div>

              {/* Deposition Dates & Elapsed Span */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-[#9BA4B5]">
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[#CBD5E1]">
                  <CalendarBlank size={14} weight="duotone" className="text-[#D6B26E]/80" />
                  <span>{dep1Date}</span>
                  <ArrowRight size={12} weight="bold" className="text-[#667085]" />
                  <span>{dep2Date}</span>
                </span>
                {elapsedSpan && (
                  <>
                    <span className="text-[#4B556B]">·</span>
                    <span className="font-mono text-[11.5px] text-[#D6B26E]/90">
                      {elapsedSpan}
                    </span>
                  </>
                )}
                {durationMs !== null && !isAnalyzing && (
                  <>
                    <span className="hidden text-[#4B556B] sm:inline">·</span>
                    <span className="hidden font-mono text-[11px] text-[#667085] tabular-nums sm:inline">
                      Verified in {durationMs < 1000 ? `${durationMs}ms` : `${(durationMs / 1000).toFixed(2)}s`}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Right Action: Re-Analyze Button */}
            <div className="flex shrink-0 items-center gap-2.5 self-start lg:self-center">
              {activeFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onFilterChange('ALL')}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 font-mono text-[11px] text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:text-[#EDE9DF]"
                >
                  Clear filter
                </button>
              )}

              <motion.button
                type="button"
                whileHover={!isAnalyzing ? { y: -0.5 } : undefined}
                whileTap={!isAnalyzing ? { scale: 0.985 } : undefined}
                onClick={onReAnalyze}
                disabled={isAnalyzing}
                className={cn(
                  'inline-flex h-10 items-center gap-2 rounded-xl border border-[#D6B26E]/35 bg-gradient-to-b from-[#1A1F2E] to-[#111622] px-4 text-[13px] font-medium text-[#EDE9DF] transition-all duration-150',
                  'hover:border-[#D6B26E]/60 hover:text-[#F8E7C1] hover:shadow-[0_0_24px_-6px_rgba(214,178,110,0.35)]',
                  'disabled:cursor-wait disabled:opacity-65',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/55',
                  'shadow-[inset_0_1px_0_rgba(214,178,110,0.18)]',
                )}
              >
                <ArrowClockwise
                  size={15}
                  weight="bold"
                  className={cn('text-[#D6B26E]', isAnalyzing && 'animate-spin')}
                />
                <span>{isAnalyzing ? 'Analyzing...' : 'Re-Analyze'}</span>
              </motion.button>
            </div>
          </div>

          {/* 4 Interactive Obsidian KPI Bento Tiles */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* Tile 1: Direct Contradictions */}
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              transition={{ duration: 0.16 }}
              onClick={() => handleToggleFilter('DIRECT')}
              aria-pressed={activeFilter === 'DIRECT'}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-xl border p-3.5 text-left transition-all duration-150',
                'bg-[#0E131D]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
                activeFilter === 'DIRECT'
                  ? 'border-[#EF4444]/65 bg-[#EF4444]/[0.11] shadow-[0_0_28px_-10px_rgba(239,68,68,0.5),inset_0_1px_0_rgba(248,113,113,0.22)]'
                  : 'border-white/[0.07] hover:border-[#EF4444]/40 hover:bg-[#141824] hover:shadow-[0_0_24px_-12px_rgba(239,68,68,0.4)]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#9BA4B5] group-hover:text-[#FCA5A5]">
                  Direct Contradictions
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#EF4444]/25 bg-[#EF4444]/[0.12] text-[#F87171]">
                  <WarningOctagon size={15} weight="duotone" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="font-mono text-[28px] font-semibold leading-none text-[#F87171] tabular-nums">
                  {report ? directCount : '—'}
                </span>
                <span className="text-[11px] text-[#7D879B]">
                  {activeFilter === 'DIRECT' ? 'Filter active' : 'Click to filter'}
                </span>
              </div>
            </motion.button>

            {/* Tile 2: Inferential Contradictions */}
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              transition={{ duration: 0.16 }}
              onClick={() => handleToggleFilter('INFERENTIAL')}
              aria-pressed={activeFilter === 'INFERENTIAL'}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-xl border p-3.5 text-left transition-all duration-150',
                'bg-[#0E131D]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
                activeFilter === 'INFERENTIAL'
                  ? 'border-[#F59E0B]/65 bg-[#F59E0B]/[0.11] shadow-[0_0_28px_-10px_rgba(245,158,11,0.48),inset_0_1px_0_rgba(251,191,36,0.22)]'
                  : 'border-white/[0.07] hover:border-[#F59E0B]/40 hover:bg-[#141824] hover:shadow-[0_0_24px_-12px_rgba(245,158,11,0.38)]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#9BA4B5] group-hover:text-[#FDE68A]">
                  Inferential Contradictions
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#F59E0B]/25 bg-[#F59E0B]/[0.12] text-[#FBBF24]">
                  <GitBranch size={15} weight="duotone" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="font-mono text-[28px] font-semibold leading-none text-[#FBBF24] tabular-nums">
                  {report ? inferentialCount : '—'}
                </span>
                <span className="text-[11px] text-[#7D879B]">
                  {activeFilter === 'INFERENTIAL' ? 'Filter active' : 'Click to filter'}
                </span>
              </div>
            </motion.button>

            {/* Tile 3: Avg. Deterministic Confidence */}
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => {
                    if (onInspectConfidence) {
                      onInspectConfidence();
                    } else {
                      onFilterChange('ALL');
                    }
                  }}
                  className={cn(
                    'group relative flex flex-col justify-between overflow-hidden rounded-xl border border-white/[0.07] bg-[#0E131D]/90 p-3.5 text-left transition-all duration-150',
                    'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
                    'hover:border-[#D6B26E]/45 hover:bg-[#141925] hover:shadow-[0_0_24px_-12px_rgba(214,178,110,0.42)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#9BA4B5] group-hover:text-[#E5C585]">
                      <span>Avg. Deterministic Confidence</span>
                      <Info size={12} weight="regular" className="text-[#667085]" />
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6B26E]/30 bg-[#D6B26E]/[0.11] text-[#D6B26E]">
                      <SlidersHorizontal size={15} weight="duotone" />
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[28px] font-semibold leading-none text-[#D6B26E] tabular-nums">
                      {avgConfidence !== null ? `${Math.round(avgConfidence)}%` : '—'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#7D879B]">
                      <Sparkle size={11} weight="duotone" className="text-[#D6B26E]/80" />
                      <span>6-factor math · 0 LLM score</span>
                    </span>
                  </div>
                </motion.button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="bottom"
                  sideOffset={8}
                  className="z-50 w-[300px] rounded-xl border border-[#222A3C] bg-[#0D111A]/95 p-3 text-[11.5px] text-[#CBD5E1] shadow-2xl backdrop-blur-xl"
                >
                  <p className="font-medium text-[#EDE9DF]">
                    100% Deterministic 6-Factor Scoring Engine
                  </p>
                  <p className="mt-1 leading-relaxed text-[#9BA4B5]">
                    LLMs are strictly barred from outputting scores. Every score is computed
                    deterministically from verified signals:
                  </p>
                  <div className="mt-2 space-y-1 border-t border-white/[0.07] pt-2">
                    {SIX_FACTORS_SUMMARY.map((factor) => (
                      <div
                        key={factor.label}
                        className="flex items-center justify-between font-mono text-[10.5px]"
                      >
                        <span className="text-[#9BA4B5]">{factor.label}</span>
                        <span className="text-[#D6B26E] tabular-nums">{factor.pts}</span>
                      </div>
                    ))}
                  </div>
                  <Tooltip.Arrow className="fill-[#222A3C]" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            {/* Tile 4: Suppressed False Positives */}
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              transition={{ duration: 0.16 }}
              onClick={onJumpToSuppressed}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-xl border border-white/[0.07] bg-[#0E131D]/90 p-3.5 text-left transition-all duration-150',
                'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
                'hover:border-[#94A3B8]/40 hover:bg-[#141925] hover:shadow-[0_0_24px_-12px_rgba(148,163,184,0.3)]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#9BA4B5] group-hover:text-[#CBD5E1]">
                  Suppressed False Positives
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#94A3B8]/25 bg-[#94A3B8]/[0.09] text-[#94A3B8]">
                  <FunnelSimple size={15} weight="duotone" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="font-mono text-[28px] font-semibold leading-none text-[#94A3B8] tabular-nums">
                  {report ? suppressedCount : '—'}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-[#7D879B] group-hover:text-[#CBD5E1]">
                  <span>Jump to tray</span>
                  <ArrowRight
                    size={11}
                    weight="bold"
                    className="transition-transform group-hover:translate-x-0.5"
                  />
                </span>
              </div>
            </motion.button>
          </div>

          {/* Animated 3-Stage Pipeline Progress Bar */}
          <AnimatePresence>
            {isAnalyzing && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginTop: 0 }}
                animate={{ opacity: 1, height: 'auto', marginTop: 16 }}
                exit={{ opacity: 0, height: 0, marginTop: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="rounded-xl border border-[#D6B26E]/25 bg-[#090C12]/90 p-3.5 shadow-[inset_0_1px_0_rgba(214,178,110,0.1)]">
                  {/* Continuous shimmering progress track */}
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <motion.div
                      initial={{ width: '12%' }}
                      animate={{
                        width: currentStage === 1 ? '34%' : currentStage === 2 ? '68%' : '94%',
                      }}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      className="relative h-full rounded-full bg-gradient-to-r from-[#A68240] via-[#D6B26E] to-[#F3D79B]"
                    >
                      <span className="pipeline-shimmer absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                    </motion.div>
                  </div>

                  {/* 3 Stage Indicators */}
                  <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
                    {PIPELINE_STAGES.map((stage) => {
                      const isDone = currentStage > stage.step;
                      const isCurrent = currentStage === stage.step;
                      return (
                        <div
                          key={stage.step}
                          className={cn(
                            'flex items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors',
                            isCurrent
                              ? 'border-[#D6B26E]/35 bg-[#D6B26E]/[0.08]'
                              : isDone
                                ? 'border-[#34D399]/20 bg-[#10B981]/[0.05]'
                                : 'border-white/[0.05] bg-white/[0.015] opacity-55',
                          )}
                        >
                          <div className="mt-0.5 shrink-0">
                            {isDone ? (
                              <CheckCircle
                                size={15}
                                weight="duotone"
                                className="text-[#34D399]"
                              />
                            ) : isCurrent ? (
                              <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#D6B26E]/60" />
                                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#D6B26E]" />
                              </span>
                            ) : (
                              <span className="inline-flex h-3.5 w-3.5 rounded-full border border-white/[0.18]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p
                              className={cn(
                                'truncate font-mono text-[11px] font-medium',
                                isCurrent
                                  ? 'text-[#F3D79B]'
                                  : isDone
                                    ? 'text-[#6EE7B7]'
                                    : 'text-[#8B95A9]',
                              )}
                            >
                              {stage.label}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-[#667085]">
                              {stage.detail}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>
    </Tooltip.Provider>
  );
}
