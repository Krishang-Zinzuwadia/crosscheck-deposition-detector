'use client';

import { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import * as Tooltip from '@radix-ui/react-tooltip';
import { toast } from 'sonner';
import {
  ArrowCounterClockwise,
  BookmarkSimple,
  Check,
  CheckCircle,
  Copy,
  EyeSlash,
  Info,
} from '@phosphor-icons/react';
import type { AnalyzedFinding } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface FindingInspectorProps {
  finding: AnalyzedFinding | null;
  isSuppressedItem: boolean;
  isPinned: boolean;
  note: string;
  totalActiveCount: number;
  suppressedCount: number;
  onTogglePin: (id: string) => void;
  onDismiss: (id: string) => void;
  onPromoteSuppressed: (id: string) => void;
  onNoteChange: (id: string, note: string) => void;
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

export function FindingInspector({
  finding,
  isSuppressedItem,
  isPinned,
  note,
  totalActiveCount,
  suppressedCount,
  onTogglePin,
  onDismiss,
  onPromoteSuppressed,
  onNoteChange,
}: FindingInspectorProps) {
  const [tab, setTab] = useState<'score' | 'script' | 'rebuttal' | 'notes'>('score');
  const [copied, setCopied] = useState(false);

  if (!finding) {
    return (
      <aside className="flex flex-col h-full min-h-0 bg-[#0B0B0E] items-center justify-center p-8 text-center">
        {totalActiveCount === 0 ? (
          <div className="max-w-[280px]">
            <CheckCircle size={22} weight="regular" className="text-emerald-400 mx-auto mb-2.5" />
            <p className="text-[14px] font-medium text-zinc-100">
              No impeachable contradictions
            </p>
            <p className="text-[12.5px] text-zinc-500 mt-1.5 leading-[1.55]">
              Both depositions are consistent.
              {suppressedCount > 0
                ? ` ${suppressedCount} harmless variance${suppressedCount === 1 ? '' : 's'} were filtered out in the bottom-left tray.`
                : ''}
            </p>
          </div>
        ) : (
          <div className="max-w-[240px]">
            <p className="text-[13.5px] font-medium text-zinc-300">
              Select a contradiction
            </p>
            <p className="text-[12px] text-zinc-500 mt-1">
              Click any item in the queue or press J / K to inspect its score breakdown and FRE 613 script.
            </p>
          </div>
        )}
      </aside>
    );
  }

  const isDirect = finding.finalType === 'DIRECT';
  const isInf = finding.finalType === 'INFERENTIAL';
  const factorSum = finding.confidence.factors.reduce((s, f) => s + f.weightedPoints, 0);

  const handleCopyScript = async () => {
    const text = [
      `${finding.topic} (${finding.finalType} · ${finding.confidence.finalScore}%)`,
      `Deposition 1 (${finding.t1Grounding.citation}): "${finding.t1Grounding.verifiedQuote}"`,
      `Deposition 2 (${finding.t2Grounding.citation}): "${finding.t2Grounding.verifiedQuote}"`,
      '',
      `1. Commit: ${finding.impeachmentScript.commit}`,
      `2. Credit: ${finding.impeachmentScript.credit}`,
      `3. Confront: ${finding.impeachmentScript.confront}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Copied FRE 613 script');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard copy failed');
    }
  };

  return (
    <aside className="flex flex-col h-full min-h-0 bg-[#0B0B0E]">
      {/* Inspector Header */}
      <div className="shrink-0 px-4 pt-3.5 pb-3 border-b border-[#1E1E24]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-200">
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  isDirect ? 'bg-red-500' : isInf ? 'bg-amber-500' : 'bg-zinc-500'
                )}
              />
              {isDirect
                ? 'Direct'
                : isInf
                  ? 'Inferential'
                  : 'Suppressed FP'}
            </span>
            <span className="text-zinc-700">·</span>
            <span className="text-[12px] text-zinc-500 truncate">
              {MECHANISM_LABELS[finding.contradictionMechanism]}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isSuppressedItem ? (
              <button
                type="button"
                onClick={() => {
                  onPromoteSuppressed(finding.id);
                  toast.success('Restored to active queue');
                }}
                className="btn-tactile h-7 px-2 rounded-[5px] bg-[#17171D] hover:bg-[#1F1F27] text-[12px] text-zinc-200 inline-flex items-center gap-1"
              >
                <ArrowCounterClockwise size={12} />
                <span>Restore</span>
              </button>
            ) : (
              <>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        onTogglePin(finding.id);
                        toast.success(
                          isPinned ? 'Unpinned finding' : 'Pinned for cross-examination'
                        );
                      }}
                      aria-label={isPinned ? 'Unpin finding' : 'Pin finding'}
                      className={cn(
                        'btn-tactile h-7 w-7 rounded-[5px] flex items-center justify-center',
                        isPinned
                          ? 'text-blue-400 bg-blue-500/10'
                          : 'text-zinc-500 hover:text-zinc-200 hover:bg-[#16161C]'
                      )}
                    >
                      <BookmarkSimple size={15} weight={isPinned ? 'fill' : 'regular'} />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={5}
                      className="z-50 rounded-[5px] bg-[#141418] border border-[#282830] px-2 py-1 text-[11.5px] text-zinc-200"
                    >
                      {isPinned ? 'Pinned' : 'Pin for cross-exam'}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>

                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        onDismiss(finding.id);
                        toast.success('Dismissed to false positives');
                      }}
                      aria-label="Dismiss as false positive"
                      className="btn-tactile h-7 w-7 rounded-[5px] text-zinc-500 hover:text-zinc-200 hover:bg-[#16161C] flex items-center justify-center"
                    >
                      <EyeSlash size={15} />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={5}
                      className="z-50 rounded-[5px] bg-[#141418] border border-[#282830] px-2 py-1 text-[11.5px] text-zinc-200"
                    >
                      Dismiss as false positive
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </>
            )}
          </div>
        </div>

        <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-zinc-100 leading-[1.35] mt-2">
          {finding.topic}
        </h2>

        <p className="text-[12.5px] text-zinc-400 leading-[1.55] mt-1.5">
          {finding.legalSignificance}
        </p>
      </div>

      {/* Tabs + Scrollable Detail */}
      <Tabs.Root
        value={tab}
        onValueChange={(v) => setTab(v as typeof tab)}
        className="flex-1 flex flex-col min-h-0"
      >
        <Tabs.List className="h-9 shrink-0 px-4 border-b border-[#1E1E24] flex items-center gap-5">
          {[
            { id: 'score', label: 'Score' },
            { id: 'script', label: 'FRE 613' },
            { id: 'rebuttal', label: 'Rebuttal' },
            { id: 'notes', label: note.trim() ? 'Notes •' : 'Notes' },
          ].map((item) => (
            <Tabs.Trigger
              key={item.id}
              value={item.id}
              className={cn(
                'h-full text-[12.5px] font-medium border-b-2 -mb-px transition-colors cursor-pointer',
                tab === item.id
                  ? 'text-zinc-100 border-blue-500'
                  : 'text-zinc-500 border-transparent hover:text-zinc-300'
              )}
            >
              {item.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <div className="flex-1 overflow-y-auto thin-scroll p-4">
          {/* TAB 1: DETERMINISTIC SCORE PROOF */}
          <Tabs.Content value="score" className="outline-none space-y-5">
            {/* Hero score row */}
            <div className="flex items-end justify-between gap-3 pb-4 border-b border-[#1C1C22]">
              <div>
                <div className="text-[11.5px] text-zinc-500">
                  Deterministic confidence
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="font-mono text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-zinc-50 leading-none">
                    {finding.confidence.finalScore}%
                  </span>
                  <span className="text-[12px] text-zinc-500">
                    {finding.confidence.impeachmentStrength.toLowerCase()} impact
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="font-mono text-[11px] text-zinc-400">
                  {finding.classification.ruleId}
                </div>
                {finding.overridden ? (
                  <div className="text-[11.5px] text-blue-400 mt-0.5">
                    Overrode {finding.llmCandidateType.toLowerCase()}
                  </div>
                ) : (
                  <div className="text-[11.5px] text-zinc-500 mt-0.5">
                    Zero LLM score
                  </div>
                )}
              </div>
            </div>

            {/* Interval math callout if numeric/temporal */}
            {finding.intervalComparison.domain !== 'NONE' && (
              <div className="rounded-[6px] bg-[#121216] border border-[#222229] px-3 py-2.5 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-zinc-200">
                    Interval check ({finding.intervalComparison.domain.toLowerCase()})
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[11px]',
                      finding.intervalComparison.overlaps ? 'text-emerald-400' : 'text-amber-400'
                    )}
                  >
                    {finding.intervalComparison.overlaps ? 'Overlapping' : 'Disjoint'}
                  </span>
                </div>
                <p className="text-zinc-400 mt-1 leading-[1.5]">
                  {finding.intervalComparison.summary}
                </p>
              </div>
            )}

            {/* 6 Factors */}
            <div className="space-y-3.5">
              {finding.confidence.factors.map((f) => {
                const widthPct = Math.max(2, Math.min(100, Math.round(f.rawScore * 100)));
                return (
                  <div key={f.key} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-zinc-200">
                        {f.label}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-zinc-200">
                        {f.weightedPoints.toFixed(1)}
                        <span className="text-zinc-600">/{f.weight}</span>
                      </span>
                    </div>

                    <div className="h-[3px] w-full rounded-full bg-[#1E1E24] overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className={cn(
                          'h-full rounded-full transition-[width] duration-300',
                          f.rawScore >= 0.8
                            ? 'bg-zinc-200'
                            : f.rawScore >= 0.55
                              ? 'bg-zinc-400'
                              : 'bg-zinc-600'
                        )}
                      />
                    </div>

                    <p className="text-[12px] text-zinc-500 leading-[1.45]">
                      {f.explanation}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Arithmetic footer */}
            <div className="pt-3.5 border-t border-[#1C1C22] space-y-2 text-[12px]">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Formula sum</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {factorSum.toFixed(1)} → {finding.confidence.finalScore}%
                </span>
              </div>

              {finding.confidence.guardrailsApplied.map((g) => (
                <div
                  key={g.id}
                  className="flex items-start justify-between gap-2 rounded-[5px] bg-[#121216] border border-[#222229] px-2.5 py-1.5 text-[11.5px] text-zinc-400"
                >
                  <span>
                    <strong className="text-zinc-200 font-medium">{g.label}:</strong> {g.reason}
                  </span>
                  <span className="font-mono text-zinc-300 shrink-0 tabular-nums">
                    {g.beforeScore}→{g.afterScore}%
                  </span>
                </div>
              ))}
            </div>
          </Tabs.Content>

          {/* TAB 2: FRE 613 CROSS-EXAM SCRIPT */}
          <Tabs.Content value="script" className="outline-none space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-zinc-200">
                Commit · Credit · Confront
              </span>
              <button
                type="button"
                onClick={handleCopyScript}
                className="btn-tactile h-7 px-2.5 rounded-[5px] bg-[#16161C] hover:bg-[#1E1E26] border border-[#26262F] text-[12px] font-medium text-zinc-200 inline-flex items-center gap-1.5"
              >
                {copied ? (
                  <>
                    <Check size={12} weight="bold" className="text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={12} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            {finding.inferenceChain.bridgingAssumption && (
              <div className="rounded-[6px] bg-[#131318] border-l-2 border-amber-500 px-3 py-2 text-[12.5px] text-zinc-300 leading-[1.5]">
                <span className="text-amber-400 font-medium">Bridging step: </span>
                {finding.inferenceChain.bridgingAssumption}
              </div>
            )}

            <div className="space-y-3 text-[13px] leading-[1.6]">
              <div className="space-y-1">
                <div className="text-[11.5px] font-medium text-zinc-500">1. Commit</div>
                <p className="text-zinc-200">{finding.impeachmentScript.commit}</p>
              </div>
              <div className="space-y-1 pt-2 border-t border-[#1A1A20]">
                <div className="text-[11.5px] font-medium text-zinc-500">2. Credit</div>
                <p className="text-zinc-200">{finding.impeachmentScript.credit}</p>
              </div>
              <div className="space-y-1 pt-2 border-t border-[#1A1A20]">
                <div className="text-[11.5px] font-medium text-red-400">3. Confront</div>
                <p className="text-zinc-100 font-medium">{finding.impeachmentScript.confront}</p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1C1C22] space-y-2 text-[12px] text-zinc-400">
              <div>
                <span className="font-mono text-zinc-500">{finding.t1Grounding.citation}</span>
                <p className="text-zinc-300 mt-0.5">&ldquo;{finding.t1Grounding.verifiedQuote}&rdquo;</p>
              </div>
              <div>
                <span className="font-mono text-zinc-500">{finding.t2Grounding.citation}</span>
                <p className="text-zinc-300 mt-0.5">&ldquo;{finding.t2Grounding.verifiedQuote}&rdquo;</p>
              </div>
            </div>
          </Tabs.Content>

          {/* TAB 3: DEFENSE REBUTTAL */}
          <Tabs.Content value="rebuttal" className="outline-none space-y-4 text-[13px] leading-[1.6]">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1C1C22]">
              <span className="text-[12.5px] font-medium text-zinc-200 inline-flex items-center gap-1.5">
                <Info size={14} className="text-zinc-400" />
                Opposing counsel angle
              </span>
              <span className="font-mono text-[11px] text-zinc-400">
                {finding.defenseRebuttal.reconcilable ? 'Reconcilable' : 'Irreconcilable'}
              </span>
            </div>

            <p className="text-zinc-300">{finding.defenseRebuttal.defenseArgument}</p>

            <div className="pt-3 border-t border-[#1C1C22]">
              <div className="text-[12px] font-medium text-zinc-200 mb-1">
                Counter-impeachment response
              </div>
              <p className="text-zinc-400">{finding.defenseRebuttal.counterImpeachmentTip}</p>
            </div>
          </Tabs.Content>

          {/* TAB 4: ATTORNEY NOTES */}
          <Tabs.Content value="notes" className="outline-none space-y-2">
            <label
              htmlFor="attorney-notes-field"
              className="block text-[12px] text-zinc-400"
            >
              Case notes (persisted locally in your browser)
            </label>
            <textarea
              id="attorney-notes-field"
              name="attorney-notes"
              value={note}
              onChange={(e) => onNoteChange(finding.id, e.target.value)}
              rows={8}
              placeholder="Add exhibit citations, follow-up questions, or motions..."
              className="w-full rounded-[6px] bg-[#111115] border border-[#23232B] focus:border-blue-500/70 p-3 text-[13px] text-zinc-100 placeholder:text-zinc-600 outline-none resize-y"
            />
          </Tabs.Content>
        </div>
      </Tabs.Root>
    </aside>
  );
}
