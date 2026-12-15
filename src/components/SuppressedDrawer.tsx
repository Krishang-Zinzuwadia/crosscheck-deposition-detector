'use client';

import {
  Archive,
  ArrowCounterClockwise,
  CaretDown,
  EyeSlash,
  FunnelSimple,
  LinkSimple,
  ShieldCheck,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import type { AnalyzedFinding } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface SuppressedDrawerProps {
  suppressedFindings: AnalyzedFinding[];
  dismissedActiveFindings: AnalyzedFinding[];
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectFinding: (id: string) => void;
  onRestoreDismissed: (id: string) => void;
  onPromoteSuppressed: (id: string) => void;
}

export function SuppressedDrawer({
  suppressedFindings,
  dismissedActiveFindings,
  isOpen,
  onToggleOpen,
  onSelectFinding,
  onRestoreDismissed,
  onPromoteSuppressed,
}: SuppressedDrawerProps) {
  const totalQuarantined = suppressedFindings.length + dismissedActiveFindings.length;

  const handleRestoreDismissed = (finding: AnalyzedFinding) => {
    onRestoreDismissed(finding.id);
    toast.success(`Restored "${finding.topic}" to active findings`);
  };

  const handlePromoteSuppressed = (finding: AnalyzedFinding) => {
    onPromoteSuppressed(finding.id);
    toast.success(`Promoted "${finding.topic}" to active impeachment list`);
  };

  return (
    <section
      aria-label="Quarantined false positives and dismissed noise"
      className="rounded-xl border border-white/[0.07] bg-[#0A0D14]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden"
    >
      {/* Collapsed / Expandable Header Trigger */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className={cn(
          'flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors duration-150',
          'hover:bg-[#111622]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#94A3B8]/40',
          isOpen && 'border-b border-white/[0.06] bg-[#0E131D]/90',
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#94A3B8]/25 bg-[#94A3B8]/[0.09] text-[#94A3B8]">
            <FunnelSimple size={14} weight="duotone" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-medium text-[#CBD5E1]">
                Suppressed False Positives ({totalQuarantined})
              </span>
              <span className="hidden text-[#4B556B] sm:inline">·</span>
              <span className="text-[11.5px] text-[#7D879B]">
                Kept out of active brief
              </span>
            </div>
            {(suppressedFindings.length > 0 || dismissedActiveFindings.length > 0) && (
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[#667085] tabular-nums">
                <span>{suppressedFindings.length} engine-filtered</span>
                {dismissedActiveFindings.length > 0 && (
                  <>
                    <span>·</span>
                    <span>{dismissedActiveFindings.length} counsel-dismissed</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.025] px-2 py-1 font-mono text-[10.5px] text-[#94A3B8]">
          <span>{isOpen ? 'Hide' : 'Inspect'}</span>
          <CaretDown
            size={12}
            weight="bold"
            className={cn(
              'transition-transform duration-200',
              isOpen && 'rotate-180',
            )}
          />
        </span>
      </button>

      {/* Smooth Animated Quarantined Tray Body */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="suppressed-tray-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-3 p-3.5">
              {totalQuarantined === 0 ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-[#0D111A] px-3 py-3 text-[12px] text-[#8B95A9]">
                  <ShieldCheck size={16} weight="duotone" className="shrink-0 text-[#34D399]" />
                  <span>
                    No false positives or counsel-dismissed candidates in quarantine for this matter.
                  </span>
                </div>
              ) : (
                <>
                  {/* Counsel-Dismissed Active Items */}
                  {dismissedActiveFindings.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 px-0.5">
                        <EyeSlash size={12} weight="duotone" className="text-[#94A3B8]" />
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7D879B]">
                          Dismissed by Trial Counsel ({dismissedActiveFindings.length})
                        </span>
                      </div>

                      {dismissedActiveFindings.map((finding) => (
                        <div
                          key={finding.id}
                          onClick={() => onSelectFinding(finding.id)}
                          className="group cursor-pointer rounded-xl border border-[#94A3B8]/20 bg-[#0D111A]/90 p-3 transition-colors hover:border-[#94A3B8]/40 hover:bg-[#111622]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded border border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#CBD5E1]">
                                  <Archive size={11} weight="duotone" />
                                  <span>Counsel Dismissed · {finding.finalType}</span>
                                </span>
                                <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[#9BA4B5] tabular-nums">
                                  {finding.confidence.finalScore}%
                                </span>
                              </div>
                              <p className="font-serif text-[14.5px] font-medium text-[#CBD5E1]">
                                {finding.topic}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRestoreDismissed(finding);
                              }}
                              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[#D6B26E]/35 bg-[#D6B26E]/[0.10] px-2.5 text-[11px] font-medium text-[#E5C585] transition-colors hover:border-[#D6B26E]/60 hover:bg-[#D6B26E]/[0.18]"
                            >
                              <ArrowCounterClockwise size={12} weight="bold" />
                              <span>Restore to Active</span>
                            </button>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[#7D879B]">
                            <span className="inline-flex items-center gap-1 rounded border border-white/[0.06] bg-[#090C12] px-1.5 py-0.5">
                              <LinkSimple size={9} weight="bold" />
                              <span>Dep 1: {finding.t1Grounding.citation}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 rounded border border-white/[0.06] bg-[#090C12] px-1.5 py-0.5">
                              <LinkSimple size={9} weight="bold" />
                              <span>Dep 2: {finding.t2Grounding.citation}</span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Deterministic Engine Suppressed False Positives */}
                  {suppressedFindings.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 px-0.5">
                        <FunnelSimple size={12} weight="duotone" className="text-[#94A3B8]" />
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7D879B]">
                          Deterministic Verification Gate Filters ({suppressedFindings.length})
                        </span>
                      </div>

                      {suppressedFindings.map((finding) => {
                        const suppressionLabel =
                          finding.classification.suppressionCategory ?? 'Non-Impeachable Variance';
                        const hasInterval = finding.intervalComparison.domain !== 'NONE';
                        const t1Quote =
                          finding.t1Grounding.verifiedQuote || finding.t1Grounding.requestedQuote;
                        const t2Quote =
                          finding.t2Grounding.verifiedQuote || finding.t2Grounding.requestedQuote;

                        return (
                          <div
                            key={finding.id}
                            onClick={() => onSelectFinding(finding.id)}
                            className="group cursor-pointer rounded-xl border border-white/[0.07] bg-[#0C1018] p-3 transition-colors hover:border-[#94A3B8]/35 hover:bg-[#111622]"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-1.5">
                                {/* Exact Suppression Rule Badge + Capped Score */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center rounded border border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CBD5E1]">
                                    Rule {finding.classification.ruleId}: {suppressionLabel}
                                  </span>
                                  <span className="inline-flex items-center rounded border border-white/[0.08] bg-[#090C12] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#94A3B8] tabular-nums">
                                    {finding.confidence.finalScore}% (capped ≤ 25%)
                                  </span>
                                  {finding.overridden && (
                                    <span className="rounded border border-[#D6B26E]/30 bg-[#D6B26E]/[0.08] px-1.5 py-0.5 font-mono text-[9.5px] text-[#E5C585]">
                                      LLM {finding.llmCandidateType} → Quarantined
                                    </span>
                                  )}
                                </div>

                                <h4 className="font-serif text-[14.5px] font-medium text-[#CBD5E1]">
                                  {finding.topic}
                                </h4>
                              </div>

                              {/* Attorney Escape-Hatch Button */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePromoteSuppressed(finding);
                                }}
                                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.10] bg-white/[0.03] px-2.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#D6B26E]/45 hover:bg-[#D6B26E]/[0.12] hover:text-[#F3D79B]"
                              >
                                <ArrowCounterClockwise size={12} weight="bold" />
                                <span>Restore to Active</span>
                              </button>
                            </div>

                            {/* Compact Side-by-Side Quote Preview */}
                            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="rounded-lg border border-white/[0.05] bg-[#080B10] px-2.5 py-1.5">
                                <span className="font-mono text-[9.5px] text-[#667085]">
                                  Dep 1 · {finding.t1Grounding.citation}
                                </span>
                                <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[#94A3B8]">
                                  &ldquo;{t1Quote}&rdquo;
                                </p>
                              </div>
                              <div className="rounded-lg border border-white/[0.05] bg-[#080B10] px-2.5 py-1.5">
                                <span className="font-mono text-[9.5px] text-[#667085]">
                                  Dep 2 · {finding.t2Grounding.citation}
                                </span>
                                <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[#94A3B8]">
                                  &ldquo;{t2Quote}&rdquo;
                                </p>
                              </div>
                            </div>

                            {/* Interval / Compatibility Explanation */}
                            <div className="mt-2 rounded-lg border border-white/[0.05] bg-[#090C12]/80 px-2.5 py-2 text-[11.5px] leading-relaxed text-[#8B95A9]">
                              {hasInterval && (
                                <p className="font-mono text-[10.5px] text-[#94A3B8]">
                                  {finding.intervalComparison.summary}
                                </p>
                              )}
                              <p className={hasInterval ? 'mt-1' : undefined}>
                                {finding.classification.reason}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
