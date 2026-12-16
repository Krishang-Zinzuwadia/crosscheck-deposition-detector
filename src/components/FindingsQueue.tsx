'use client';

import { useMemo } from 'react';
import {
  ArrowCounterClockwise,
  BookmarkSimple,
  CaretDown,
  CaretRight,
  CheckCircle,
  FunnelSimple,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { AnalysisReport, AnalyzedFinding } from '@/engine/types';
import { cn } from '@/lib/cn';

export type QueueTab = 'ALL' | 'DIRECT' | 'INFERENTIAL' | 'PINNED';
export type QueueSort = 'CONFIDENCE' | 'STRENGTH' | 'ORDER';

export interface FindingsQueueProps {
  report: AnalysisReport | null;
  activeTab: QueueTab;
  sortBy: QueueSort;
  selectedFindingId: string | null;
  pinnedIds: Set<string>;
  dismissedIds: Set<string>;
  promotedIds: Set<string>;
  suppressedOpen: boolean;
  onTabChange: (tab: QueueTab) => void;
  onSortChange: (sort: QueueSort) => void;
  onSelectFinding: (id: string) => void;
  onToggleSuppressedOpen: () => void;
  onRestoreDismissed: (id: string) => void;
  onPromoteSuppressed: (id: string) => void;
}

const STRENGTH_RANK: Record<AnalyzedFinding['confidence']['impeachmentStrength'], number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function FindingsQueue({
  report,
  activeTab,
  sortBy,
  selectedFindingId,
  pinnedIds,
  dismissedIds,
  promotedIds,
  suppressedOpen,
  onTabChange,
  onSortChange,
  onSelectFinding,
  onToggleSuppressedOpen,
  onRestoreDismissed,
  onPromoteSuppressed,
}: FindingsQueueProps) {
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
  const infCount = activePool.filter((f) => f.finalType === 'INFERENTIAL').length;
  const pinnedCount = activePool.filter((f) => pinnedIds.has(f.id)).length;
  const totalSuppressed = suppressedPool.length + dismissedPool.length;

  const visibleFindings = useMemo(() => {
    const filtered = activePool.filter((f) => {
      if (activeTab === 'DIRECT') return f.finalType === 'DIRECT';
      if (activeTab === 'INFERENTIAL') return f.finalType === 'INFERENTIAL';
      if (activeTab === 'PINNED') return pinnedIds.has(f.id);
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'CONFIDENCE') return b.confidence.finalScore - a.confidence.finalScore;
      if (sortBy === 'STRENGTH') {
        const d =
          STRENGTH_RANK[b.confidence.impeachmentStrength] -
          STRENGTH_RANK[a.confidence.impeachmentStrength];
        return d !== 0 ? d : b.confidence.finalScore - a.confidence.finalScore;
      }
      return a.t1Grounding.lineStart - b.t1Grounding.lineStart;
    });
  }, [activePool, activeTab, pinnedIds, sortBy]);

  return (
    <aside className="flex flex-col h-full min-h-0 bg-[#0B0B0E]">
      {/* Queue header + sort */}
      <div className="h-10 shrink-0 px-3.5 border-b border-[#1E1E24] flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-zinc-300">
          Contradictions
        </span>
        <select
          id="queue-sort"
          name="queue-sort"
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as QueueSort)}
          aria-label="Sort contradictions"
          className="bg-transparent text-[11.5px] text-zinc-500 hover:text-zinc-300 outline-none cursor-pointer"
        >
          <option value="CONFIDENCE" className="bg-[#111114] text-zinc-200">
            By score
          </option>
          <option value="STRENGTH" className="bg-[#111114] text-zinc-200">
            By impact
          </option>
          <option value="ORDER" className="bg-[#111114] text-zinc-200">
            By line
          </option>
        </select>
      </div>

      {/* Compact filter bar */}
      <div className="px-2.5 py-2 border-b border-[#1A1A20] flex items-center gap-1">
        {(
          [
            { id: 'ALL', label: 'All', count: activePool.length },
            { id: 'DIRECT', label: 'Direct', count: directCount },
            { id: 'INFERENTIAL', label: 'Infer.', count: infCount },
            { id: 'PINNED', label: 'Pinned', count: pinnedCount },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={cn(
                'flex-1 h-7 px-1.5 rounded-[5px] text-[12px] font-medium transition-colors flex items-center justify-center gap-1 cursor-pointer',
                isActive
                  ? 'bg-[#1B1B22] text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-[#131318]'
              )}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scannable Linear-style list */}
      <div className="flex-1 overflow-y-auto thin-scroll p-1.5 space-y-0.5">
        {activePool.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <CheckCircle size={20} weight="regular" className="text-emerald-400 mx-auto mb-2" />
            <p className="text-[13px] font-medium text-zinc-200">
              No contradictions found
            </p>
            <p className="text-[12px] text-zinc-500 mt-1 leading-[1.5]">
              Testimony is materially consistent across both transcripts.
            </p>
          </div>
        ) : visibleFindings.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12.5px] text-zinc-500">
            No items in this filter.
          </div>
        ) : (
          visibleFindings.map((f) => {
            const isSelected = f.id === selectedFindingId;
            const isDirect = f.finalType === 'DIRECT';
            const isPinned = pinnedIds.has(f.id);

            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFinding(f.id)}
                className={cn(
                  'w-full text-left rounded-[6px] px-2.5 py-2.5 transition-colors cursor-pointer group',
                  isSelected
                    ? 'bg-[#191920] text-zinc-50'
                    : 'text-zinc-300 hover:bg-[#131318]'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full mt-[5px] shrink-0',
                        isDirect ? 'bg-red-500' : 'bg-amber-500'
                      )}
                    />
                    <span className="text-[13px] font-medium leading-[1.35] line-clamp-2">
                      {f.topic}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'font-mono text-[12px] tabular-nums shrink-0 mt-0.5',
                      isSelected ? 'text-zinc-100 font-semibold' : 'text-zinc-400'
                    )}
                  >
                    {f.confidence.finalScore}%
                  </span>
                </div>

                <div className="mt-1.5 pl-4 flex items-center justify-between gap-2 text-[11.5px] text-zinc-500">
                  <span className="truncate font-mono">
                    L{f.t1Grounding.lineStart} → L{f.t2Grounding.lineStart}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {f.overridden && (
                      <span className="text-[10.5px] text-blue-400 font-medium">
                        Override
                      </span>
                    )}
                    {isPinned && (
                      <BookmarkSimple size={12} weight="fill" className="text-blue-400" />
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Quiet bottom suppressed false positives section */}
      {totalSuppressed > 0 && (
        <div className="shrink-0 border-t border-[#1E1E24] bg-[#09090B]">
          <button
            type="button"
            onClick={onToggleSuppressedOpen}
            aria-expanded={suppressedOpen}
            className="w-full h-9 px-3 flex items-center justify-between gap-2 text-[12px] text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <FunnelSimple size={13} />
              <span>{totalSuppressed} filtered false positive{totalSuppressed === 1 ? '' : 's'}</span>
            </span>
            {suppressedOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
          </button>

          {suppressedOpen && (
            <div className="max-h-[210px] overflow-y-auto thin-scroll border-t border-[#1A1A20] p-1.5 space-y-0.5">
              {suppressedPool.map((f) => {
                const isSelected = f.id === selectedFindingId;
                return (
                  <div
                    key={f.id}
                    onClick={() => onSelectFinding(f.id)}
                    className={cn(
                      'rounded-[5px] px-2.5 py-2 cursor-pointer transition-colors',
                      isSelected ? 'bg-[#18181F]' : 'hover:bg-[#121217]'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[12px] text-zinc-400 leading-[1.35] line-clamp-1">
                        {f.topic}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-zinc-600 shrink-0">
                        {f.confidence.finalScore}%
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] text-zinc-600 truncate">
                        {f.classification.ruleId}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPromoteSuppressed(f.id);
                          toast.success('Restored to active queue');
                        }}
                        className="text-[11px] text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1"
                      >
                        <ArrowCounterClockwise size={11} />
                        <span>Restore</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {dismissedPool.map((f) => (
                <div
                  key={`d-${f.id}`}
                  onClick={() => onSelectFinding(f.id)}
                  className="rounded-[5px] px-2.5 py-2 hover:bg-[#121217] cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-zinc-400 truncate">{f.topic}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestoreDismissed(f.id);
                        toast.success('Restored dismissed finding');
                      }}
                      className="text-[11px] text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1 shrink-0"
                    >
                      <ArrowCounterClockwise size={11} />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
