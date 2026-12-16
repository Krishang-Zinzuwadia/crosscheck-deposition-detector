'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeSlash,
  LinkBreak,
  LinkSimple,
  MagnifyingGlass,
  X,
} from '@phosphor-icons/react';
import type {
  AnalyzedFinding,
  ParsedTranscript,
  QuoteGroundingResult,
  TranscriptLine,
} from '@/engine/types';
import { cn } from '@/lib/cn';

export interface TranscriptViewerProps {
  transcript1: ParsedTranscript | null;
  transcript2: ParsedTranscript | null;
  findings: AnalyzedFinding[];
  suppressedFindings?: AnalyzedFinding[];
  selectedFindingId: string | null;
  scrollTrigger?: number;
  isLoading?: boolean;
  onSelectFinding: (findingId: string | null) => void;
}

interface HighlightRange {
  start: number;
  end: number;
  findingId: string;
  type: AnalyzedFinding['finalType'];
  isSelected: boolean;
}

function buildLineHighlights(
  line: TranscriptLine,
  findings: AnalyzedFinding[],
  side: 't1' | 't2',
  selectedFindingId: string | null
): HighlightRange[] {
  if (line.role !== 'ANSWER' && line.role !== 'NARRATIVE') return [];
  const ranges: HighlightRange[] = [];

  for (const f of findings) {
    const g: QuoteGroundingResult = side === 't1' ? f.t1Grounding : f.t2Grounding;
    if (g.matchType === 'UNGROUNDED' || g.charEnd <= g.charStart) continue;
    const overlapStart = Math.max(line.charStart, g.charStart);
    const overlapEnd = Math.min(line.charEnd, g.charEnd);
    if (overlapEnd <= overlapStart) continue;

    ranges.push({
      start: overlapStart - line.charStart,
      end: overlapEnd - line.charStart,
      findingId: f.id,
      type: f.finalType,
      isSelected: f.id === selectedFindingId,
    });
  }

  ranges.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return Number(b.isSelected) - Number(a.isSelected);
  });

  const resolved: HighlightRange[] = [];
  for (const r of ranges) {
    const prev = resolved[resolved.length - 1];
    if (!prev || r.start >= prev.end) {
      resolved.push(r);
    } else if (r.isSelected && !prev.isSelected) {
      resolved[resolved.length - 1] = r;
    }
  }
  return resolved;
}

function renderSearchHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="bg-blue-500/30 text-zinc-50 rounded-[2px] px-0.5">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function HighlightedLineText({
  rawText,
  ranges,
  searchQuery,
  onSelectFinding,
}: {
  rawText: string;
  ranges: HighlightRange[];
  searchQuery: string;
  onSelectFinding: (id: string) => void;
}) {
  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  ranges.forEach((r, idx) => {
    if (r.start > cursor) {
      nodes.push(
        <span key={`pre-${idx}`}>
          {renderSearchHighlightedText(rawText.slice(cursor, r.start), searchQuery)}
        </span>
      );
    }
    const slice = rawText.slice(r.start, r.end);
    const isDirect = r.type === 'DIRECT';
    const isInf = r.type === 'INFERENTIAL';

    nodes.push(
      <button
        key={`hl-${idx}-${r.findingId}`}
        type="button"
        data-finding-anchor={r.isSelected ? r.findingId : undefined}
        onClick={() => onSelectFinding(r.findingId)}
        className={cn(
          'inline text-left rounded-[3px] px-0.5 -mx-0.5 cursor-pointer transition-colors underline decoration-[1.5px] underline-offset-[3px]',
          isDirect &&
            (r.isSelected
              ? 'bg-red-500/20 text-zinc-50 decoration-red-400'
              : 'bg-red-500/8 hover:bg-red-500/14 text-zinc-200 decoration-red-500/50'),
          isInf &&
            (r.isSelected
              ? 'bg-amber-500/20 text-zinc-50 decoration-amber-400'
              : 'bg-amber-500/8 hover:bg-amber-500/14 text-zinc-200 decoration-amber-500/50'),
          !isDirect &&
            !isInf &&
            (r.isSelected
              ? 'bg-zinc-600/25 text-zinc-100 decoration-zinc-400'
              : 'bg-zinc-700/15 text-zinc-300 decoration-zinc-500/50')
        )}
      >
        {renderSearchHighlightedText(slice, searchQuery)}
      </button>
    );
    cursor = r.end;
  });

  if (cursor < rawText.length) {
    nodes.push(
      <span key="tail">
        {renderSearchHighlightedText(rawText.slice(cursor), searchQuery)}
      </span>
    );
  }

  return <>{nodes}</>;
}

function TranscriptColumn({
  transcript,
  side,
  findings,
  selectedFindingId,
  searchQuery,
  showObjections,
  scrollRef,
  onScroll,
  onSelectFinding,
}: {
  transcript: ParsedTranscript;
  side: 't1' | 't2';
  findings: AnalyzedFinding[];
  selectedFindingId: string | null;
  searchQuery: string;
  showObjections: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSelectFinding: (id: string) => void;
}) {
  const dateLabel = transcript.metadata.depositionDate ?? transcript.label;
  const hasPages = transcript.lines.some((l) => l.pageNumber !== null);

  return (
    <div className="flex flex-col min-h-0 h-full bg-[#09090B]">
      {/* Minimal column header */}
      <div className="h-9 shrink-0 px-3.5 border-b border-[#1A1A20] bg-[#0B0B0E] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12px] font-medium text-zinc-300 shrink-0">
            {side === 't1' ? 'Deposition 1' : 'Deposition 2'}
          </span>
          <span className="text-[12px] text-zinc-500 truncate">{dateLabel}</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-zinc-600 shrink-0">
          {transcript.totalTurns} turns
        </span>
      </div>

      {/* Manuscript lines */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto thin-scroll px-3 py-3 space-y-0.5"
      >
        {transcript.lines.map((line) => {
          if (line.role === 'OBJECTION' && !showObjections) return null;

          if (!line.rawText.trim()) {
            return <div key={line.lineNumber} className="h-2.5" aria-hidden="true" />;
          }

          if (line.role === 'HEADER') {
            return (
              <div
                key={line.lineNumber}
                className="flex items-baseline gap-3 px-2 py-1.5 mb-2 border-b border-[#1A1A20]"
              >
                <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-600 select-none">
                  {hasPages && line.pageNumber !== null
                    ? `P${line.pageNumber}`
                    : String(line.lineNumber).padStart(2, '0')}
                </span>
                <span className="text-[13px] font-medium text-zinc-300">
                  {line.rawText}
                </span>
              </div>
            );
          }

          if (line.role === 'OBJECTION' || line.role === 'COLLOQUY') {
            return (
              <div
                key={line.lineNumber}
                className="flex items-baseline gap-3 px-2 py-1 rounded-[4px] bg-[#111115]"
              >
                <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-700 select-none">
                  {hasPages && line.pageNumber !== null
                    ? `${line.pageNumber}:${line.lineNumber}`
                    : String(line.lineNumber).padStart(2, '0')}
                </span>
                <div className="flex-1 text-[12.5px] italic text-zinc-600 leading-[1.55]">
                  <span>{line.rawText}</span>
                  <span className="ml-2 not-italic font-mono text-[10.5px] text-zinc-600">
                    [excluded]
                  </span>
                </div>
              </div>
            );
          }

          const ranges = buildLineHighlights(line, findings, side, selectedFindingId);
          const hasSelectedOnLine = ranges.some((r) => r.isSelected);
          const isQuestion = line.role === 'QUESTION';
          const lineCode =
            hasPages && line.pageNumber !== null
              ? `${line.pageNumber}:${line.lineNumber}`
              : String(line.lineNumber).padStart(2, '0');

          return (
            <div
              key={line.lineNumber}
              data-side={side}
              data-line={line.lineNumber}
              data-selected-line={hasSelectedOnLine ? 'true' : undefined}
              className={cn(
                'flex items-baseline gap-3 px-2 py-1 rounded-[4px] transition-colors',
                isQuestion && 'pt-2.5',
                hasSelectedOnLine && 'bg-[#141419]'
              )}
            >
              <span
                className={cn(
                  'w-8 shrink-0 text-right font-mono text-[11px] tabular-nums select-none',
                  hasSelectedOnLine ? 'text-zinc-300 font-medium' : 'text-zinc-600'
                )}
              >
                {lineCode}
              </span>

              <div
                className={cn(
                  'flex-1 min-w-0 leading-[1.68] break-words',
                  isQuestion
                    ? 'text-[13px] text-zinc-500'
                    : 'text-[14px] text-zinc-100'
                )}
              >
                {ranges.length === 0 ? (
                  renderSearchHighlightedText(line.rawText, searchQuery)
                ) : (
                  <HighlightedLineText
                    rawText={line.rawText}
                    ranges={ranges}
                    searchQuery={searchQuery}
                    onSelectFinding={onSelectFinding}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TranscriptViewer({
  transcript1,
  transcript2,
  findings,
  suppressedFindings = [],
  selectedFindingId,
  scrollTrigger = 0,
  isLoading = false,
  onSelectFinding,
}: TranscriptViewerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [syncScroll, setSyncScroll] = useState(true);
  const [showObjections, setShowObjections] = useState(true);

  const leftRef = useRef<HTMLDivElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);
  const activeScrollerRef = useRef<'left' | 'right' | null>(null);

  const combinedFindings = useMemo(() => {
    const selectedSuppressed = suppressedFindings.find((f) => f.id === selectedFindingId);
    return selectedSuppressed ? [...findings, selectedSuppressed] : findings;
  }, [findings, suppressedFindings, selectedFindingId]);

  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    const countIn = (txt?: string) => {
      if (!txt) return 0;
      const lower = txt.toLowerCase();
      let count = 0;
      let idx = 0;
      while ((idx = lower.indexOf(q, idx)) !== -1) {
        count++;
        idx += q.length;
      }
      return count;
    };
    return countIn(transcript1?.rawText) + countIn(transcript2?.rawText);
  }, [searchQuery, transcript1, transcript2]);

  const totalObjections =
    (transcript1?.totalObjections ?? 0) + (transcript2?.totalObjections ?? 0);

  // Container-scoped jump-to-highlight (never moves outer window scroll!)
  useEffect(() => {
    if (!selectedFindingId) {
      if (leftRef.current) leftRef.current.scrollTop = 0;
      if (rightRef.current) rightRef.current.scrollTop = 0;
      return;
    }

    const scrollContainer = (container: HTMLDivElement | null) => {
      if (!container) return;
      const target =
        container.querySelector(`[data-finding-anchor="${selectedFindingId}"]`) ??
        container.querySelector('[data-selected-line="true"]');
      if (target instanceof HTMLElement) {
        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const offsetTop = targetRect.top - containerRect.top + container.scrollTop;
        const desiredTop = Math.max(0, offsetTop - container.clientHeight * 0.38);
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
      }
    };

    const raf = window.requestAnimationFrame(() => {
      scrollContainer(leftRef.current);
      scrollContainer(rightRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedFindingId, scrollTrigger, transcript1?.rawText]);

  const handleSyncedScroll = (source: 'left' | 'right') => {
    if (!syncScroll) return;
    if (activeScrollerRef.current && activeScrollerRef.current !== source) return;
    activeScrollerRef.current = source;

    const src = source === 'left' ? leftRef.current : rightRef.current;
    const dst = source === 'left' ? rightRef.current : leftRef.current;
    if (src && dst) {
      const maxSrc = src.scrollHeight - src.clientHeight;
      const maxDst = dst.scrollHeight - dst.clientHeight;
      if (maxSrc > 0 && maxDst > 0) {
        dst.scrollTop = (src.scrollTop / maxSrc) * maxDst;
      }
    }

    window.requestAnimationFrame(() => {
      activeScrollerRef.current = null;
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#09090B]">
      {/* Slim 40px utility bar */}
      <div className="h-10 shrink-0 px-3.5 border-b border-[#1E1E24] bg-[#0B0B0E] flex items-center justify-between gap-3">
        <div className="relative flex items-center flex-1 max-w-[260px]">
          <MagnifyingGlass
            size={13}
            className="absolute left-2.5 text-zinc-500 pointer-events-none"
          />
          <input
            id="transcript-search"
            name="transcript-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search testimony..."
            aria-label="Search deposition testimony"
            className={cn(
              'w-full h-7 pl-7 rounded-[5px] bg-[#131317] border border-[#222229] focus:border-blue-500/70 text-[12.5px] text-zinc-100 placeholder:text-zinc-600 outline-none',
              searchQuery ? 'pr-12' : 'pr-2.5'
            )}
          />
          {searchQuery && (
            <div className="absolute right-1.5 flex items-center gap-1">
              <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                {searchHits}
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="p-0.5 text-zinc-500 hover:text-zinc-200"
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden xl:flex items-center gap-3 mr-2 text-[11.5px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
              Direct
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Inferential
            </span>
          </div>

          {totalObjections > 0 && (
            <button
              type="button"
              onClick={() => setShowObjections((v) => !v)}
              className="btn-tactile h-7 px-2 rounded-[5px] text-[12px] text-zinc-400 hover:text-zinc-100 hover:bg-[#16161B] flex items-center gap-1.5"
            >
              {showObjections ? <Eye size={13} /> : <EyeSlash size={13} />}
              <span>{showObjections ? 'Objections' : `${totalObjections} hidden`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSyncScroll((v) => !v)}
            className={cn(
              'btn-tactile h-7 px-2 rounded-[5px] text-[12px] flex items-center gap-1.5',
              syncScroll
                ? 'text-zinc-200 bg-[#17171D]'
                : 'text-zinc-500 hover:text-zinc-200 hover:bg-[#141419]'
            )}
          >
            {syncScroll ? <LinkSimple size={13} /> : <LinkBreak size={13} />}
            <span className="hidden sm:inline">Sync</span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-zinc-500 p-8">
          <div className="h-4 w-4 rounded-full border-2 border-zinc-800 border-t-blue-500 animate-spin" />
          <p className="text-[13px] text-zinc-400">
            Verifying spans and deterministic confidence...
          </p>
        </div>
      ) : transcript1 && transcript2 ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1E1E24]">
          <TranscriptColumn
            transcript={transcript1}
            side="t1"
            findings={combinedFindings}
            selectedFindingId={selectedFindingId}
            searchQuery={searchQuery}
            showObjections={showObjections}
            scrollRef={leftRef}
            onScroll={() => handleSyncedScroll('left')}
            onSelectFinding={(id) => onSelectFinding(id)}
          />
          <TranscriptColumn
            transcript={transcript2}
            side="t2"
            findings={combinedFindings}
            selectedFindingId={selectedFindingId}
            searchQuery={searchQuery}
            showObjections={showObjections}
            scrollRef={rightRef}
            onScroll={() => handleSyncedScroll('right')}
            onSelectFinding={(id) => onSelectFinding(id)}
          />
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-[13.5px] text-zinc-500">
          Load two transcripts to begin review.
        </div>
      )}
    </div>
  );
}
