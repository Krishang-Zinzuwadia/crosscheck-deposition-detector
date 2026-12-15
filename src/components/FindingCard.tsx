'use client';

import { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import * as Tooltip from '@radix-ui/react-tooltip';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  BookmarkSimple,
  CaretDown,
  Check,
  Copy,
  EyeSlash,
  Scales,
  ShieldWarning,
} from '@phosphor-icons/react';
import type { AnalyzedFinding, HedgingMarker } from '@/engine/types';
import { ConfidenceBreakdown } from '@/components/ConfidenceBreakdown';
import { cn } from '@/lib/cn';

export interface FindingCardProps {
  finding: AnalyzedFinding;
  rank: number;
  isSelected: boolean;
  isPinned: boolean;
  note: string;
  onSelect: () => void;
  onTogglePin: () => void;
  onDismissToSuppressed: () => void;
  onNoteChange: (note: string) => void;
}

const MECHANISM_LABELS: Record<AnalyzedFinding['contradictionMechanism'], string> = {
  EXPLICIT_NEGATION: 'Explicit negation',
  MUTUALLY_EXCLUSIVE_STATE: 'Mutually exclusive',
  TEMPORAL_CONFLICT: 'Temporal shift',
  QUANTITATIVE_CONFLICT: 'Quantitative clash',
  KNOWLEDGE_REVERSAL: 'Knowledge reversal',
  IMPLICIT_INFERENCE: 'Implicit inference',
  SCOPE_SHIFT_EQUIVOCATION: 'Scope shift',
  OMISSION_CONTRADICTION: 'Omission',
  APPROXIMATE_VARIANCE: 'Approximate variance',
  NON_EXCLUSIVE_ADDITION: 'Non-exclusive detail',
  CONSISTENT_REPHRASING: 'Consistent phrasing',
  MEMORY_UNCERTAINTY_ONLY: 'Memory disclaimer',
};

function renderMarkedQuote(text: string, markers: HedgingMarker[]): React.ReactNode {
  if (!markers.length) return text;
  const sorted = [...markers]
    .filter((m) => m.start >= 0 && m.end <= text.length && m.end > m.start)
    .sort((a, b) => a.start - b.start);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  sorted.forEach((m, idx) => {
    if (m.start < cursor) return;
    if (m.start > cursor) {
      nodes.push(<span key={`t-${idx}`}>{text.slice(cursor, m.start)}</span>);
    }
    const isAbsolutist = m.category === 'ABSOLUTIST';
    nodes.push(
      <Tooltip.Root key={`m-${idx}`}>
        <Tooltip.Trigger asChild>
          <span
            className={cn(
              'cursor-help',
              isAbsolutist
                ? 'underline decoration-[#C9A45A] decoration-[1.5px] underline-offset-[3px] text-[#FAF5EA]'
                : 'underline decoration-dashed decoration-[#DDA032]/80 decoration-[1.5px] underline-offset-[3px] text-[#E6DEC8]'
            )}
          >
            {text.slice(m.start, m.end)}
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={4}
            className="z-50 rounded-[5px] bg-[#1A1612] border border-[#302A23] px-2 py-1 text-[11.5px] text-[#EDE8DF] shadow-lg"
          >
            {isAbsolutist
              ? `Absolutist commitment (+${Math.round(m.impact * 100)}%)`
              : `${m.category.toLowerCase().replace(/_/g, ' ')} (${Math.round(m.impact * 100)}%)`}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    );
    cursor = m.end;
  });

  if (cursor < text.length) {
    nodes.push(<span key="tail">{text.slice(cursor)}</span>);
  }
  return <>{nodes}</>;
}

export function FindingCard({
  finding,
  rank,
  isSelected,
  isPinned,
  note,
  onSelect,
  onTogglePin,
  onDismissToSuppressed,
  onNoteChange,
}: FindingCardProps) {
  const [isExpanded, setIsExpanded] = useState(rank === 1);
  const [innerTab, setInnerTab] = useState<'score' | 'script' | 'defense' | 'notes'>('score');
  const [copiedScript, setCopiedScript] = useState(false);

  const isDirect = finding.finalType === 'DIRECT';

  const handleCopyScript = async () => {
    const scriptText = [
      `IMPEACHMENT SCRIPT — ${finding.topic} (${finding.finalType}, ${finding.confidence.finalScore}% deterministic confidence)`,
      `Deposition 1 (${finding.t1Grounding.citation}): "${finding.t1Grounding.verifiedQuote}"`,
      `Deposition 2 (${finding.t2Grounding.citation}): "${finding.t2Grounding.verifiedQuote}"`,
      '',
      `1. COMMIT: ${finding.impeachmentScript.commit}`,
      `2. CREDIT: ${finding.impeachmentScript.credit}`,
      `3. CONFRONT: ${finding.impeachmentScript.confront}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopiedScript(true);
      toast.success('FRE 613 script copied to clipboard');
      window.setTimeout(() => setCopiedScript(false), 1800);
    } catch {
      toast.error('Unable to copy to clipboard');
    }
  };

  return (
    <article
      onClick={onSelect}
      className={cn(
        'relative transition-colors cursor-pointer px-5 py-4',
        isSelected ? 'bg-[#15120F]' : 'bg-transparent hover:bg-[#12100D]'
      )}
    >
      {/* Crisp 2px semantic edge bar on selection */}
      <div
        className={cn(
          'absolute left-0 top-0 bottom-0 w-[2px] transition-opacity',
          isDirect ? 'bg-[#E55353]' : 'bg-[#DDA032]',
          isSelected ? 'opacity-100' : 'opacity-35'
        )}
      />

      {/* Row 1: Type dot + Serif title + Confidence + Pin */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-mono text-[#6E6860] tabular-nums">
              {String(rank).padStart(2, '0')}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[#EDE8DF]">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isDirect ? 'bg-[#E55353]' : 'bg-[#DDA032]'
                )}
              />
              {isDirect ? 'Direct' : 'Inferential'}
            </span>
            <span className="text-[#6E6860]">·</span>
            <span className="text-[#948E86]">
              {MECHANISM_LABELS[finding.contradictionMechanism]}
            </span>

            {finding.overridden && (
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-[#211C14] border border-[#3B3122] text-[11px] font-medium text-[#C9A45A]">
                    Overridden
                  </span>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    sideOffset={5}
                    className="z-50 max-w-[280px] rounded-[6px] bg-[#181512] border border-[#2E2923] px-2.5 py-1.5 text-[12px] text-[#DED9D0] shadow-lg"
                  >
                    Symbolic Judge corrected LLM ({finding.llmCandidateType} →{' '}
                    {finding.finalType}) via <span className="font-mono">{finding.classification.ruleId}</span>.
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            )}
          </div>

          <h3 className="font-serif text-[17.5px] font-medium text-[#F2EFE9] leading-[1.35] tracking-[-0.01em] mt-1">
            {finding.topic}
          </h3>
        </div>

        {/* Right actions: Deterministic confidence toggle + Pin */}
        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onSelect();
              setIsExpanded((v) => !v);
            }}
            aria-expanded={isExpanded}
            className={cn(
              'btn-tactile h-7 px-2.5 rounded-[5px] border font-mono text-[12.5px] font-medium tabular-nums flex items-center gap-1.5',
              isExpanded
                ? 'bg-[#1F1B15] border-[#C9A45A]/60 text-[#F2EFE9]'
                : 'bg-[#141210] border-[#28231E] text-[#E6E0D6] hover:border-[#3D362E]'
            )}
          >
            <span>{finding.confidence.finalScore}%</span>
            <CaretDown
              size={12}
              weight="bold"
              className={cn(
                'text-[#9A948B] transition-transform duration-200',
                isExpanded && 'rotate-180 text-[#C9A45A]'
              )}
            />
          </button>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                onClick={() => {
                  onTogglePin();
                  toast.success(
                    isPinned ? 'Removed from cross-exam pins' : 'Pinned for cross-examination'
                  );
                }}
                aria-label={isPinned ? 'Unpin finding' : 'Pin for cross-examination'}
                className={cn(
                  'btn-tactile h-7 w-7 rounded-[5px] flex items-center justify-center',
                  isPinned
                    ? 'text-[#C9A45A] bg-[#211C14]'
                    : 'text-[#7A746C] hover:text-[#F2EFE9] hover:bg-[#191613]'
                )}
              >
                <BookmarkSimple size={15} weight={isPinned ? 'fill' : 'regular'} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                sideOffset={5}
                className="z-50 rounded-[5px] bg-[#181512] border border-[#2E2923] px-2 py-1 text-[11.5px] text-[#EDE8DF]"
              >
                {isPinned ? 'Pinned for cross-exam' : 'Pin for cross-exam'}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>
      </div>

      {/* Row 2: Clean 2-column verbatim quote contrast (no box-in-box!) */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2.5 border-t border-[#201C18]">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#7E7870] mb-1">
            <span>Deposition 1</span>
            <span className="font-mono tabular-nums text-[#8F8980]">
              {finding.t1Grounding.citation}
            </span>
          </div>
          <p className="text-[13.5px] text-[#DFDAD1] leading-[1.58]">
            &ldquo;{renderMarkedQuote(finding.t1Grounding.verifiedQuote, finding.t1Hedging.markers)}&rdquo;
          </p>
        </div>

        <div className="min-w-0 sm:pl-4 sm:border-l sm:border-[#201C18]">
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#7E7870] mb-1">
            <span>Deposition 2</span>
            <span className="font-mono tabular-nums text-[#8F8980]">
              {finding.t2Grounding.citation}
            </span>
          </div>
          <p className="text-[13.5px] text-[#DFDAD1] leading-[1.58]">
            &ldquo;{renderMarkedQuote(finding.t2Grounding.verifiedQuote, finding.t2Hedging.markers)}&rdquo;
          </p>
        </div>
      </div>

      {/* Expandable 4-tab inspector drawer */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="mt-4 pt-3 border-t border-[#24201C]"
          >
            <Tabs.Root
              value={innerTab}
              onValueChange={(v) => setInnerTab(v as typeof innerTab)}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#221E1A] mb-3.5">
                <Tabs.List className="flex items-center gap-4">
                  {[
                    { id: 'score', label: 'Score proof' },
                    { id: 'script', label: 'FRE 613 script' },
                    { id: 'defense', label: 'Defense rebuttal' },
                    { id: 'notes', label: note.trim() ? 'Notes •' : 'Notes' },
                  ].map((tab) => (
                    <Tabs.Trigger
                      key={tab.id}
                      value={tab.id}
                      className={cn(
                        'pb-2 text-[12.5px] font-medium transition-colors border-b-2 -mb-px cursor-pointer',
                        innerTab === tab.id
                          ? 'text-[#F2EFE9] border-[#C9A45A]'
                          : 'text-[#847E76] border-transparent hover:text-[#D1CBC1]'
                      )}
                    >
                      {tab.label}
                    </Tabs.Trigger>
                  ))}
                </Tabs.List>

                <button
                  type="button"
                  onClick={() => {
                    onDismissToSuppressed();
                    toast.success('Moved to suppressed false positives');
                  }}
                  className="pb-2 text-[12px] text-[#7D776F] hover:text-[#D8D3CA] inline-flex items-center gap-1"
                >
                  <EyeSlash size={13} />
                  <span>Dismiss</span>
                </button>
              </div>

              <Tabs.Content value="score" className="outline-none">
                <ConfidenceBreakdown finding={finding} />
              </Tabs.Content>

              <Tabs.Content value="script" className="outline-none space-y-4">
                {/* Propositional Logic Chain */}
                <div className="space-y-2 text-[13px] leading-[1.55]">
                  <p className="text-[#B8B2A9]">{finding.legalSignificance}</p>
                  {finding.inferenceChain.bridgingAssumption && (
                    <div className="px-3 py-2 rounded-[5px] bg-[#18140F] border-l-2 border-[#DDA032] text-[#E6D6B5]">
                      <span className="font-medium text-[#DDA032]">Bridging inference: </span>
                      {finding.inferenceChain.bridgingAssumption}
                    </div>
                  )}
                </div>

                {/* FRE 613 Commit -> Credit -> Confront */}
                <div className="space-y-2.5 pt-2 border-t border-[#221E1A]">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#EDE8DF]">
                      <Scales size={14} weight="duotone" className="text-[#C9A45A]" />
                      Cross-examination sequence (FRE 613)
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyScript}
                      className="btn-tactile h-7 px-2.5 rounded-[5px] bg-[#171411] hover:bg-[#201C17] border border-[#2B2620] text-[12px] font-medium text-[#E6E0D6] inline-flex items-center gap-1.5"
                    >
                      {copiedScript ? (
                        <>
                          <Check size={13} weight="bold" className="text-[#3FB984]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} />
                          <span>Copy script</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="space-y-2 text-[13px] leading-[1.58]">
                    <div>
                      <span className="font-mono text-[11.5px] text-[#C9A45A] mr-2">01 Commit</span>
                      <span className="text-[#E6E1D8]">{finding.impeachmentScript.commit}</span>
                    </div>
                    <div>
                      <span className="font-mono text-[11.5px] text-[#C9A45A] mr-2">02 Credit</span>
                      <span className="text-[#E6E1D8]">{finding.impeachmentScript.credit}</span>
                    </div>
                    <div>
                      <span className="font-mono text-[11.5px] text-[#E55353] mr-2">03 Confront</span>
                      <span className="text-[#F2EFE9] font-medium">
                        {finding.impeachmentScript.confront}
                      </span>
                    </div>
                  </div>
                </div>
              </Tabs.Content>

              <Tabs.Content value="defense" className="outline-none space-y-3 text-[13px] leading-[1.58]">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#EDE8DF]">
                    <ShieldWarning size={15} weight="duotone" className="text-[#DDA032]" />
                    Anticipated opposing counsel rebuttal
                  </span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded-[4px] bg-[#181512] border border-[#2B2620] text-[#B8B2A9]">
                    {finding.defenseRebuttal.reconcilable
                      ? 'Potentially reconcilable'
                      : 'Irreconcilable under oath'}
                  </span>
                </div>

                <p className="text-[#CFC9BF]">{finding.defenseRebuttal.defenseArgument}</p>

                <div className="pt-2.5 border-t border-[#221E1A]">
                  <span className="text-[12px] font-medium text-[#C9A45A] block mb-1">
                    Counter-impeachment response
                  </span>
                  <p className="text-[#EDE8DF]">{finding.defenseRebuttal.counterImpeachmentTip}</p>
                </div>
              </Tabs.Content>

              <Tabs.Content value="notes" className="outline-none">
                <label className="block text-[12px] text-[#8E8880] mb-1.5">
                  Private trial preparation notes (saved locally per case)
                </label>
                <textarea
                  value={note}
                  onChange={(e) => onNoteChange(e.target.value)}
                  rows={3}
                  placeholder="Add exhibit cross-references, follow-up questions, or motions..."
                  className="w-full rounded-[6px] bg-[#12100D] border border-[#28231E] focus:border-[#C9A45A] p-2.5 text-[13px] text-[#F2EFE9] placeholder:text-[#666059] outline-none resize-y"
                />
              </Tabs.Content>
            </Tabs.Root>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
