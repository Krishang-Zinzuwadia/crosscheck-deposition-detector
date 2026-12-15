'use client';

import { useMemo } from 'react';
import { CheckCircle, SortAscending } from '@phosphor-icons/react';
import type { AnalysisReport, AnalyzedFinding } from '@/engine/types';
import { FindingCard } from '@/components/FindingCard';
import { SuppressedDrawer } from '@/components/SuppressedDrawer';
import { cn } from '@/lib/cn';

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
  suppressedSectionRef?: React.RefObject<HTMLDivElement | null>;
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

const STRENGTH_WEIGHT: Record<AnalyzedFinding['confidence']['impeachmentStrength'], number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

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
  selectedFindingId: _unusedSelected,
  onSelectFinding,
  onTogglePin,
  onDismissFinding,
  onRestoreDismissed,
  onPromoteSuppressed,
  onNoteChange,
  onToggleSuppressedOpen,
}: FindingsPanelProps) {
  void _unusedSelected;

  const { activePool, suppressedPool, dismissedPool } = useMemo(() => {
    if (!report) {
      return {
        activePool: [] as AnalyzedFinding[],
        suppressedPool: [] as AnalyzedFinding[],
        dismissedPool: [] as AnalyzedFinding[],
      };
    }
    const baseActive = report.activeFindings.filter((f) => !dismissedIds.has(f.id));
    const promoted = report.suppressedFindings.filter((f) => promotedIds.has(f.id));
    const remainingSuppressed = report.suppressedFindings.filter((f) => !promotedIds.has(f.id));
    const dismissed = report.activeFindings.filter((f) => dismissedIds.has(f.id));
    return {
      activePool: [...baseActive, ...promoted],
      suppressedPool: remainingSuppressed,
      dismissedPool: dismissed,
    };
  }, [report, dismissedIds, promotedIds]);

  const directCount = activePool.filter((f) => f.finalType === 'DIRECT').length;
  const inferentialCount = activePool.filter((f) => f.finalType === 'INFERENTIAL').length;
  const pinnedCount = activePool.filter((f) => pinnedIds.has(f.id)).length;

  const avgConfidence = useMemo(() => {
    if (activePool.length === 0) return null;
    const sum = activePool.reduce((acc, f) => acc + f.confidence.finalScore, 0);
    return Math.round(sum / activePool.length);
  }, [activePool]);

  const visibleFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = activePool.filter((f) => {
      if (activeTab === 'DIRECT' && f.finalType !== 'DIRECT') return false;
      if (activeTab === 'INFERENTIAL' && f.finalType !== 'INFERENTIAL') return false;
      if (activeTab === 'PINNED' && !pinnedIds.has(f.id)) return false;
      if (!q) return true;
      return (
        f.topic.toLowerCase().includes(q) ||
        f.t1Grounding.verifiedQuote.toLowerCase().includes(q) ||
        f.t2Grounding.verifiedQuote.toLowerCase().includes(q)
      );
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'CONFIDENCE') {
        return b.confidence.finalScore - a.confidence.finalScore;
      }
      if (sortBy === 'STRENGTH') {
        const diff =
          STRENGTH_WEIGHT[b.confidence.impeachmentStrength] -
          STRENGTH_WEIGHT[a.confidence.impeachmentStrength];
        return diff !== 0 ? diff : b.confidence.finalScore - a.confidence.finalScore;
      }
      return a.t1Grounding.lineStart - b.t1Grounding.lineStart;
    });

    return list;
  }, [activePool, activeTab, pinnedIds, searchQuery, sortBy]);

  const tabs: Array<{ id: FindingsTab; label: string; count: number; dot?: string }> = [
    { id: 'ALL', label: 'All', count: activePool.length },
    { id: 'DIRECT', label: 'Direct', count: directCount, dot: 'bg-[#E55353]' },
    { id: 'INFERENTIAL', label: 'Inferential', count: inferentialCount, dot: 'bg-[#DDA032]' },
    { id: 'PINNED', label: 'Pinned', count: pinnedCount },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0C0A08]">
      {/* Integrated 42px Tab + Avg Confidence + Sort strip */}
      <div className="h-[42px] shrink-0 px-5 border-b border-[#25211C] flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 h-full">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'relative h-full inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer',
                  isActive ? 'text-[#F2EFE9]' : 'text-[#847E76] hover:text-[#D1CBC1]'
                )}
              >
                {tab.dot && <span className={cn('h-1.5 w-1.5 rounded-full', tab.dot)} />}
                <span>{tab.label}</span>
                <span className="font-mono text-[11.5px] tabular-nums text-[#767069]">
                  {tab.count}
                </span>
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C9A45A]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {avgConfidence !== null && (
            <span className="hidden sm:inline font-mono text-[11.5px] tabular-nums text-[#8E8880]">
              Avg <strong className="text-[#EDE8DF] font-medium">{avgConfidence}%</strong>
            </span>
          )}

          <div className="flex items-center gap-1 text-[12px] text-[#8E8880]">
            <SortAscending size={13} />
            <select
              id="findings-sort"
              name="findings-sort"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as FindingsSort)}
              aria-label="Sort findings"
              className="bg-transparent text-[12px] text-[#C8C2B9] font-medium outline-none cursor-pointer"
            >
              <option value="CONFIDENCE" className="bg-[#141210] text-[#F2EFE9]">
                Confidence
              </option>
              <option value="STRENGTH" className="bg-[#141210] text-[#F2EFE9]">
                Impact
              </option>
              <option value="ORDER" className="bg-[#141210] text-[#F2EFE9]">
                Transcript order
              </option>
            </select>
          </div>
        </div>
      </div>

      {/* Scrollable active findings list */}
      <div className="flex-1 overflow-y-auto thin-scroll">
        {activePool.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-[380px] mx-auto">
            <div className="h-10 w-10 mx-auto rounded-full bg-[#12241C] border border-[#1E3F30] flex items-center justify-center mb-3">
              <CheckCircle size={20} weight="duotone" className="text-[#3FB984]" />
            </div>
            <h3 className="font-serif text-[19px] font-medium text-[#F2EFE9]">
              No impeachable contradictions detected
            </h3>
            <p className="text-[13.5px] text-[#9A948C] leading-[1.6] mt-2">
              The witness&apos;s sworn testimony is materially consistent across both transcripts.
              {suppressedPool.length > 0
                ? ` ${suppressedPool.length} minor approximation${suppressedPool.length === 1 ? '' : 's'} were evaluated and safely filtered below.`
                : ''}
            </p>
          </div>
        ) : visibleFindings.length === 0 ? (
          <div className="px-6 py-12 text-center text-[13.5px] text-[#8E8880]">
            No contradictions match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-[#221E1A]">
            {visibleFindings.map((finding, idx) => (
              <FindingCard
                key={finding.id}
                finding={finding}
                rank={idx + 1}
                isSelected={finding.id === selectedFindingId}
                isPinned={pinnedIds.has(finding.id)}
                note={notes[finding.id] ?? ''}
                onSelect={() => onSelectFinding(finding.id)}
                onTogglePin={() => onTogglePin(finding.id)}
                onDismissToSuppressed={() => onDismissFinding(finding.id)}
                onNoteChange={(val) => onNoteChange(finding.id, val)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Docked Quarantined False Positives Tray (out of the lawyer's active list) */}
      <div ref={suppressedSectionRef}>
        <SuppressedDrawer
          suppressedFindings={suppressedPool}
          dismissedActiveFindings={dismissedPool}
          isOpen={suppressedOpen}
          onToggleOpen={onToggleSuppressedOpen}
          onSelectFinding={onSelectFinding}
          onRestoreDismissed={onRestoreDismissed}
          onPromoteSuppressed={onPromoteSuppressed}
        />
      </div>
    </div>
  );
}
