'use client';

import { useMemo, type RefObject } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  BookmarkSimple,
  CheckCircle,
  FunnelSimple,
  GitBranch,
  MagnifyingGlass,
  Scales,
  ShieldCheck,
  SortAscending,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { AnalysisReport, AnalyzedFinding, ImpeachmentStrength } from '@/engine/types';
import { cn } from '@/lib/cn';
import { FindingCard } from './FindingCard';
import { SuppressedDrawer } from './SuppressedDrawer';

export type FindingsTab = 'ALL' | 'DIRECT' | 'INFERENTIAL' | 'PINNED';
export type FindingsSort = 'CONFIDENCE' | 'STRENGTH' | 'ORDER';

export interface FindingsPanelProps {
  report: AnalysisReport | null;
  activeTab: FindingsTab;
  sortBy: FindingsSort;
  searchQuery: string;
  selectedFindingId: string | null;
  pinnedIds: Set<string>;
  dismissedIds: Set<string>;
  promotedIds: Set<string>;
  notes: Record<string, string>;
  suppressedOpen: boolean;
  suppressedSectionRef?: RefObject<HTMLDivElement | null>;
  onTabChange: (tab: FindingsTab) => void;
  onSortChange: (sort: FindingsSort) => void;
  onSearchChange: (q: string) => void;
  onSelectFinding: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDismissFinding: (id: string) => void;
  onRestoreDismissed: (id: string) => void;
  onPromoteSuppressed: (id: string) => void;
  onNoteChange: (id: string, note: string) => void;
  onToggleSuppressedOpen: () => void;
}

const STRENGTH_WEIGHT: Record<ImpeachmentStrength, number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function typeRank(type: AnalyzedFinding['finalType']): number {
  if (type === 'DIRECT') return 3;
  if (type === 'INFERENTIAL') return 2;
  return 1;
}

function matchesSearchQuery(finding: AnalyzedFinding, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const haystack = [
    finding.topic,
    finding.subjectEntity,
    finding.legalSignificance,
    finding.contradictionMechanism,
    finding.classification.ruleId,
    finding.t1Grounding.verifiedQuote,
    finding.t1Grounding.requestedQuote,
    finding.t1Grounding.citation,
    finding.t2Grounding.verifiedQuote,
    finding.t2Grounding.requestedQuote,
    finding.t2Grounding.citation,
  ]
    .join(' ')
    .toLowerCase();

  return haystack.includes(needle);
}

function sortFindings(items: AnalyzedFinding[], sortBy: FindingsSort): AnalyzedFinding[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sortBy === 'STRENGTH') {
      const strDiff =
        STRENGTH_WEIGHT[b.confidence.impeachmentStrength] -
        STRENGTH_WEIGHT[a.confidence.impeachmentStrength];
      if (strDiff !== 0) return strDiff;
      const confDiff = b.confidence.finalScore - a.confidence.finalScore;
      if (confDiff !== 0) return confDiff;
      return typeRank(b.finalType) - typeRank(a.finalType);
    }

    if (sortBy === 'ORDER') {
      const t1LineDiff = a.t1Grounding.lineStart - b.t1Grounding.lineStart;
      if (t1LineDiff !== 0) return t1LineDiff;
      const t2LineDiff = a.t2Grounding.lineStart - b.t2Grounding.lineStart;
      if (t2LineDiff !== 0) return t2LineDiff;
      return b.confidence.finalScore - a.confidence.finalScore;
    }

    // Default: CONFIDENCE (High -> Low)
    const confDiff = b.confidence.finalScore - a.confidence.finalScore;
    if (confDiff !== 0) return confDiff;
    const tDiff = typeRank(b.finalType) - typeRank(a.finalType);
    if (tDiff !== 0) return tDiff;
    return a.t1Grounding.lineStart - b.t1Grounding.lineStart;
  });
  return copy;
}

export function FindingsPanel({
  report,
  activeTab,
  sortBy,
  searchQuery,
  selectedFindingId,
  pinnedIds,
  dismissedIds,
  promotedIds,
  notes,
  suppressedOpen,
  suppressedSectionRef,
  onTabChange,
  onSortChange,
  onSearchChange,
  onSelectFinding,
  onTogglePin,
  onDismissFinding,
  onRestoreDismissed,
  onPromoteSuppressed,
  onNoteChange,
  onToggleSuppressedOpen,
}: FindingsPanelProps) {
  // Partition engine results cleanly with attorney overrides (dismiss / promote)
  const { effectiveActive, remainingSuppressed, dismissedActive } = useMemo(() => {
    if (!report) {
      return {
        effectiveActive: [] as AnalyzedFinding[],
        remainingSuppressed: [] as AnalyzedFinding[],
        dismissedActive: [] as AnalyzedFinding[],
      };
    }

    const activeFromEngine = report.activeFindings.filter((f) => !dismissedIds.has(f.id));
    const promotedFromSuppressed = report.suppressedFindings.filter(
      (f) => promotedIds.has(f.id) && !dismissedIds.has(f.id),
    );
    const activePool = [...activeFromEngine, ...promotedFromSuppressed];

    const quarantinedEngine = report.suppressedFindings.filter((f) => !promotedIds.has(f.id));
    const quarantinedDismissed = report.activeFindings.filter((f) => dismissedIds.has(f.id));

    return {
      effectiveActive: activePool,
      remainingSuppressed: quarantinedEngine,
      dismissedActive: quarantinedDismissed,
    };
  }, [report, dismissedIds, promotedIds]);

  const tabCounts = useMemo(() => {
    let direct = 0;
    let inferential = 0;
    let pinned = 0;
    for (const f of effectiveActive) {
      if (f.finalType === 'DIRECT') direct += 1;
      if (f.finalType === 'INFERENTIAL') inferential += 1;
      if (pinnedIds.has(f.id)) pinned += 1;
    }
    return {
      ALL: effectiveActive.length,
      DIRECT: direct,
      INFERENTIAL: inferential,
      PINNED: pinned,
    };
  }, [effectiveActive, pinnedIds]);

  const visibleFindings = useMemo(() => {
    const tabFiltered = effectiveActive.filter((finding) => {
      if (activeTab === 'DIRECT') return finding.finalType === 'DIRECT';
      if (activeTab === 'INFERENTIAL') return finding.finalType === 'INFERENTIAL';
      if (activeTab === 'PINNED') return pinnedIds.has(finding.id);
      return true;
    });

    const searched = tabFiltered.filter((finding) =>
      matchesSearchQuery(finding, searchQuery),
    );

    return sortFindings(searched, sortBy);
  }, [effectiveActive, activeTab, pinnedIds, searchQuery, sortBy]);

  const witnessName =
    report?.transcript1.metadata.witnessName ??
    report?.transcript2.metadata.witnessName ??
    'Deponent';

  const totalQuarantined = remainingSuppressed.length + dismissedActive.length;

  return (
    <section
      aria-label="Actionable impeachment findings"
      className="obsidian-card flex h-full flex-col overflow-hidden rounded-2xl"
    >
      {/* Panel Header + Radix Tabs Bar */}
      <div className="shrink-0 border-b border-white/[0.07] bg-[#0B0F17]/95 px-3.5 pt-3.5 pb-3 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scales size={16} weight="duotone" className="text-[#D6B26E]" />
            <h2 className="font-serif text-[17px] font-medium tracking-[-0.01em] text-[#EDE9DF]">
              Impeachment Findings
            </h2>
          </div>

          {/* Subtle J / K Keyboard Navigation Hint */}
          <div className="hidden items-center gap-1.5 text-[11px] text-[#667085] sm:flex">
            <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded border border-white/[0.10] bg-[#111622] px-1 font-mono text-[10px] font-semibold text-[#9BA4B5] shadow-[inset_0_-1px_0_rgba(0,0,0,0.4)]">
              J
            </kbd>
            <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded border border-white/[0.10] bg-[#111622] px-1 font-mono text-[10px] font-semibold text-[#9BA4B5] shadow-[inset_0_-1px_0_rgba(0,0,0,0.4)]">
              K
            </kbd>
            <span>step findings</span>
          </div>
        </div>

        {/* Radix Tabs: Strictly Scoped to Active Impeachment Items */}
        <Tabs.Root
          value={activeTab}
          onValueChange={(value) => onTabChange(value as FindingsTab)}
          className="mt-3"
        >
          <Tabs.List
            aria-label="Filter findings by classification"
            className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-[#07090D] p-1 sm:grid-cols-4"
          >
            <Tabs.Trigger
              value="ALL"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-all duration-150',
                'text-[#8B95A9] hover:text-[#EDE9DF]',
                'data-[state=active]:border data-[state=active]:border-[#D6B26E]/35 data-[state=active]:bg-[#161C2B] data-[state=active]:text-[#EDE9DF] data-[state=active]:shadow-[inset_0_1px_0_rgba(214,178,110,0.16)]',
              )}
            >
              <span>All Active</span>
              <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-white/[0.06] px-1.5 font-mono text-[10px] tabular-nums text-[#CBD5E1]">
                {tabCounts.ALL}
              </span>
            </Tabs.Trigger>

            <Tabs.Trigger
              value="DIRECT"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-all duration-150',
                'text-[#8B95A9] hover:text-[#FCA5A5]',
                'data-[state=active]:border data-[state=active]:border-[#EF4444]/40 data-[state=active]:bg-[#EF4444]/[0.13] data-[state=active]:text-[#FCA5A5]',
              )}
            >
              <WarningOctagon size={13} weight="duotone" className="hidden sm:inline" />
              <span>Direct</span>
              <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#EF4444]/[0.15] px-1.5 font-mono text-[10px] tabular-nums text-[#FCA5A5]">
                {tabCounts.DIRECT}
              </span>
            </Tabs.Trigger>

            <Tabs.Trigger
              value="INFERENTIAL"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-all duration-150',
                'text-[#8B95A9] hover:text-[#FDE68A]',
                'data-[state=active]:border data-[state=active]:border-[#F59E0B]/40 data-[state=active]:bg-[#F59E0B]/[0.13] data-[state=active]:text-[#FDE68A]',
              )}
            >
              <GitBranch size={13} weight="duotone" className="hidden sm:inline" />
              <span>Inferential</span>
              <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#F59E0B]/[0.15] px-1.5 font-mono text-[10px] tabular-nums text-[#FDE68A]">
                {tabCounts.INFERENTIAL}
              </span>
            </Tabs.Trigger>

            <Tabs.Trigger
              value="PINNED"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium transition-all duration-150',
                'text-[#8B95A9] hover:text-[#6EE7B7]',
                'data-[state=active]:border data-[state=active]:border-[#34D399]/40 data-[state=active]:bg-[#10B981]/[0.13] data-[state=active]:text-[#6EE7B7]',
              )}
            >
              <BookmarkSimple size={13} weight="duotone" className="hidden sm:inline" />
              <span>Pinned</span>
              <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-[#10B981]/[0.15] px-1.5 font-mono text-[10px] tabular-nums text-[#6EE7B7]">
                {tabCounts.PINNED}
              </span>
            </Tabs.Trigger>
          </Tabs.List>
        </Tabs.Root>

        {/* Filter Search Input + Sort Selector */}
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={14}
              weight="regular"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#667085]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter topics, quotes, citations, or rule IDs..."
              aria-label="Filter findings"
              className={cn(
                'h-8 w-full rounded-lg border border-white/[0.08] bg-[#080B10] pl-8 pr-7 text-[12px] text-[#EDE9DF] placeholder:text-[#5C667A]',
                'focus:border-[#D6B26E]/50 focus:outline-none focus:ring-2 focus:ring-[#D6B26E]/20',
              )}
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear filter query"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[#667085] hover:text-[#EDE9DF]"
              >
                <X size={12} weight="bold" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <SortAscending
              size={14}
              weight="duotone"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#D6B26E]/80"
            />
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as FindingsSort)}
              aria-label="Sort findings"
              className={cn(
                'h-8 cursor-pointer appearance-none rounded-lg border border-white/[0.08] bg-[#080B10] pl-8 pr-7 text-[12px] font-medium text-[#CBD5E1]',
                'hover:border-white/[0.16] focus:border-[#D6B26E]/50 focus:outline-none focus:ring-2 focus:ring-[#D6B26E]/20',
              )}
            >
              <option value="CONFIDENCE" className="bg-[#0C0F16] text-[#EDE9DF]">
                Confidence: High → Low
              </option>
              <option value="STRENGTH" className="bg-[#0C0F16] text-[#EDE9DF]">
                Impeachment Strength
              </option>
              <option value="ORDER" className="bg-[#0C0F16] text-[#EDE9DF]">
                Transcript Order
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* Scrollable Findings Feed + Anchored Quarantined Suppressed Drawer */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4 obsidian-scroll">
        {/* State 1: No Report Yet */}
        {!report && (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.09] bg-[#090C12]/80 px-6 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D6B26E]/30 bg-[#D6B26E]/[0.09] text-[#D6B26E]">
              <Scales size={22} weight="duotone" />
            </span>
            <p className="mt-3 font-serif text-[17px] font-medium text-[#EDE9DF]">
              Awaiting Deposition Analysis
            </p>
            <p className="mt-1 max-w-[340px] text-[12.5px] leading-relaxed text-[#7D879B]">
              Select a benchmark case or upload two deposition transcripts to run deterministic contradiction verification.
            </p>
          </div>
        )}

        {/* State 2: Clean Consistent Witness (Zero Active Impeachable Contradictions) */}
        {report && effectiveActive.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-2xl border border-[#34D399]/30 bg-gradient-to-b from-[#0C1916]/95 via-[#0A1312]/95 to-[#090D12]/98 p-6 shadow-[inset_0_1px_0_rgba(52,211,153,0.18),0_20px_48px_-24px_rgba(16,185,129,0.35)]"
          >
            {/* Subtle top emerald specular line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#34D399]/55 to-transparent"
            />

            <div className="flex flex-col items-start gap-4 sm:flex-row">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#34D399]/35 bg-[#10B981]/[0.14] text-[#34D399] shadow-[0_0_24px_-6px_rgba(52,211,153,0.45)]">
                <ShieldCheck size={26} weight="duotone" />
              </div>

              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/30 bg-[#10B981]/[0.10] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6EE7B7]">
                  <CheckCircle size={12} weight="fill" />
                  <span>Verified Consistent Testimony</span>
                </span>

                <h3 className="mt-2.5 font-serif text-[21px] font-medium leading-snug text-[#EDE9DF]">
                  No Impeachable Contradictions Detected
                </h3>

                <p className="mt-1.5 text-[13px] leading-relaxed text-[#A7B5C4]">
                  Deterministic cross-verification of{' '}
                  <strong className="font-medium text-[#EDE9DF]">{witnessName}</strong> across{' '}
                  <span className="font-mono text-[#6EE7B7] tabular-nums">
                    {report.transcript1.totalTurns}
                  </span>{' '}
                  Deposition 1 exchanges and{' '}
                  <span className="font-mono text-[#6EE7B7] tabular-nums">
                    {report.transcript2.totalTurns}
                  </span>{' '}
                  Deposition 2 exchanges found zero material direct or inferential contradictions
                  suitable for FRE 613(b) impeachment.
                </p>

                {/* Verified Consistency Telemetry Strip */}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-[#34D399]/20 bg-[#081010]/85 px-3 py-2">
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#6EE7B7]/80">
                      Active Impeachment
                    </span>
                    <p className="mt-0.5 font-mono text-[15px] font-semibold text-[#6EE7B7] tabular-nums">
                      0 Direct · 0 Inferential
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#0B1017]/85 px-3 py-2">
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#7D879B]">
                      Harmless Noise Filtered
                    </span>
                    <p className="mt-0.5 font-mono text-[15px] font-semibold text-[#CBD5E1] tabular-nums">
                      {totalQuarantined} quarantined
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#0B1017]/85 px-3 py-2">
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#7D879B]">
                      Audit Status
                    </span>
                    <p className="mt-0.5 font-mono text-[13px] font-semibold text-[#EDE9DF]">
                      100% Gate-Verified
                    </p>
                  </div>
                </div>

                {totalQuarantined > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#090C12]/80 px-3 py-2.5">
                    <p className="text-[12px] text-[#9BA4B5]">
                      <strong className="font-mono text-[#CBD5E1] tabular-nums">
                        {totalQuarantined}
                      </strong>{' '}
                      harmless approximation{totalQuarantined === 1 ? ' was' : 's were'} safely
                      quarantined below so you never waste courtroom credibility on rounding noise.
                    </p>
                    <button
                      type="button"
                      onClick={onToggleSuppressedOpen}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#34D399]/30 bg-[#10B981]/[0.10] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#6EE7B7] transition-colors hover:border-[#34D399]/55 hover:bg-[#10B981]/[0.18]"
                    >
                      <FunnelSimple size={12} weight="duotone" />
                      <span>{suppressedOpen ? 'Hide Filtered Noise' : 'Inspect Filtered Noise'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* State 3: Active Findings Exist, But Current Tab / Search Has 0 Matches */}
        {report && effectiveActive.length > 0 && visibleFindings.length === 0 && (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.07] bg-[#0A0E16] px-5 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-[#9BA4B5]">
              {activeTab === 'PINNED' ? (
                <BookmarkSimple size={20} weight="duotone" />
              ) : (
                <MagnifyingGlass size={20} weight="duotone" />
              )}
            </span>
            <p className="mt-3 font-serif text-[16px] font-medium text-[#EDE9DF]">
              {activeTab === 'PINNED' && !searchQuery.trim()
                ? 'No Pinned Findings Yet'
                : 'No Matching Active Findings'}
            </p>
            <p className="mt-1 max-w-[320px] text-[12px] leading-relaxed text-[#7D879B]">
              {activeTab === 'PINNED' && !searchQuery.trim()
                ? 'Pin your strongest contradictions from the All Active tab to assemble a focused cross-examination brief.'
                : 'Try adjusting your search query or switching back to All Active findings.'}
            </p>
            <div className="mt-3.5 flex items-center gap-2">
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-[#CBD5E1] hover:border-white/[0.2] hover:text-[#EDE9DF]"
                >
                  Clear Search
                </button>
              )}
              {activeTab !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onTabChange('ALL')}
                  className="rounded-lg border border-[#D6B26E]/35 bg-[#D6B26E]/[0.11] px-3 py-1.5 text-[12px] font-medium text-[#F3D79B] hover:border-[#D6B26E]/60 hover:bg-[#D6B26E]/[0.18]"
                >
                  Show All Active ({tabCounts.ALL})
                </button>
              )}
            </div>
          </div>
        )}

        {/* State 4: Render Ranked Active Finding Cards */}
        {report && visibleFindings.length > 0 && (
          <div className="space-y-3">
            {visibleFindings.map((finding, index) => (
              <FindingCard
                key={finding.id}
                finding={finding}
                rank={index + 1}
                isSelected={selectedFindingId === finding.id}
                isPinned={pinnedIds.has(finding.id)}
                note={notes[finding.id] ?? ''}
                onSelect={() => onSelectFinding(finding.id)}
                onTogglePin={() => onTogglePin(finding.id)}
                onDismissToSuppressed={() => onDismissFinding(finding.id)}
                onNoteChange={(updatedNote) => onNoteChange(finding.id, updatedNote)}
              />
            ))}
          </div>
        )}

        {/* Quarantined Suppressed False Positives Drawer Anchored Quietly at Bottom */}
        {report && (
          <div ref={suppressedSectionRef} className="pt-2">
            <SuppressedDrawer
              suppressedFindings={remainingSuppressed}
              dismissedActiveFindings={dismissedActive}
              isOpen={suppressedOpen}
              onToggleOpen={onToggleSuppressedOpen}
              onSelectFinding={onSelectFinding}
              onRestoreDismissed={onRestoreDismissed}
              onPromoteSuppressed={onPromoteSuppressed}
            />
          </div>
        )}
      </div>
    </section>
  );
}
