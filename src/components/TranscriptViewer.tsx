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
  confidence: number;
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
      confidence: f.confidence.finalScore,
      isSelected: f.id === selectedFindingId,
    });
  }

  // Prioritize selected range on overlap
  ranges.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return Number(b.isSelected) - Number(a.isSelected);
  });

  // Flatten non-overlapping slices keeping selected spans winning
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
      <mark
        key={idx}
        className="bg-[#C9A45A]/30 text-[#FAF5EA] rounded-[2px] px-0.5"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

interface SinglePaneProps {
  transcript: ParsedTranscript;
  side: 't1' | 't2';
  findings: AnalyzedFinding[];
  selectedFindingId: string | null;
  searchQuery: string;
  showObjections: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSelectFinding: (id: string) => void;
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
}: SinglePaneProps) {
  const dateLabel = transcript.metadata.depositionDate ?? transcript.label;
  const hasPages = transcript.lines.some((l) => l.pageNumber !== null);

  return (
    <div className="flex flex-col min-h-0 h-full bg-[#100E0C]">
      {/* Minimal sticky column header */}
      <div className="h-9 shrink-0 px-4 border-b border-[#221E1A] bg-[#0E0C0A] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12px] font-medium text-[#D6D0C6] truncate">
            {side === 't1' ? 'Deposition 1' : 'Deposition 2'}
          </span>
          <span className="text-[12px] text-[#7D776F] truncate">{dateLabel}</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#6E6860] shrink-0">
          {transcript.totalTurns} Q&amp;A
          {transcript.totalObjections > 0 ? ` · ${transcript.totalObjections} obj` : ''}
        </span>
      </div>

      {/* Certified manuscript body */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto thin-scroll px-3 py-3 space-y-0.5"
      >
        {transcript.lines.map((line) => {
          if (line.role === 'OBJECTION' && !showObjections) {
            return null;
          }

          const trimmed = line.rawText.trim();
          if (!trimmed) {
            return <div key={line.lineNumber} className="h-2.5" aria-hidden="true" />;
          }

          if (line.role === 'HEADER') {
            return (
              <div
                key={line.lineNumber}
                className="flex items-baseline gap-3 px-2 py-1.5 border-b border-[#211D19] mb-2"
              >
                <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-[#555049] select-none">
                  {hasPages && line.pageNumber !== null
                    ? `P${line.pageNumber}`
                    : String(line.lineNumber).padStart(2, '0')}
                </span>
                <span className="font-serif text-[14px] font-medium text-[#C9A45A]/90">
                  {line.rawText}
                </span>
              </div>
            );
          }

          if (line.role === 'OBJECTION' || line.role === 'COLLOQUY') {
            return (
              <div
                key={line.lineNumber}
                className="flex items-baseline gap-3 px-2 py-1 rounded-[4px] bg-[#15120F]/70"
              >
                <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-[#514C46] select-none">
                  {hasPages && line.pageNumber !== null
                    ? `${line.pageNumber}:${line.lineNumber}`
                    : String(line.lineNumber).padStart(2, '0')}
                </span>
                <div className="flex-1 text-[13px] italic text-[#6E6961] leading-[1.55]">
                  <span>{line.rawText}</span>
                  <span className="ml-2 not-italic font-mono text-[10.5px] text-[#5C5750]">
                    (excluded)
                  </span>
                </div>
              </div>
            );
          }

          const ranges = buildLineHighlights(line, findings, side, selectedFindingId);
          const hasSelectedOnLine = ranges.some((r) => r.isSelected);
          const selectedRange = ranges.find((r) => r.isSelected);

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
                'group flex items-baseline gap-3 px-2 py-1 rounded-[5px] transition-colors',
                isQuestion && 'pt-2.5',
                hasSelectedOnLine && 'bg-[#191511]'
              )}
            >
              <span
                className={cn(
                  'w-10 shrink-0 text-right font-mono text-[11px] tabular-nums select-none',
                  hasSelectedOnLine ? 'text-[#C9A45A] font-medium' : 'text-[#59534C]'
                )}
              >
                {lineCode}
              </span>

              <div
                className={cn(
                  'flex-1 min-w-0 leading-[1.68] break-words',
                  isQuestion
                    ? 'text-[13.5px] text-[#9A948B] font-normal'
                    : 'text-[14.5px] text-[#EFECE6] font-normal'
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

                {selectedRange && (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 ml-2 align-baseline font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-[4px] border',
                      selectedRange.type === 'DIRECT'
                        ? 'bg-[#2A1414] text-[#F18B8B] border-[#522323]'
                        : selectedRange.type === 'INFERENTIAL'
                          ? 'bg-[#291F0F] text-[#EBB85E] border-[#4E3A19]'
                          : 'bg-[#1C1A18] text-[#A29C94] border-[#332E29]'
                    )}
                  >
                    {selectedRange.type === 'DIRECT'
                      ? 'Direct'
                      : selectedRange.type === 'INFERENTIAL'
                        ? 'Inferential'
                        : 'Filtered'}{' '}
                    · {selectedRange.confidence}%
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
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
              ? 'bg-[#E55353]/22 text-[#FFF4F4] decoration-[#E55353] citation-focus-ring'
              : 'bg-[#E55353]/8 hover:bg-[#E55353]/16 text-[#F5EFEA] decoration-[#E55353]/60'),
          isInf &&
            (r.isSelected
              ? 'bg-[#DDA032]/22 text-[#FFF9EC] decoration-[#DDA032] citation-focus-ring'
              : 'bg-[#DDA032]/8 hover:bg-[#DDA032]/16 text-[#F5EFEA] decoration-[#DDA032]/60'),
          !isDirect &&
            !isInf &&
            (r.isSelected
              ? 'bg-[#8F8A84]/25 text-[#F2EFE9] decoration-[#A8A29A]'
              : 'bg-[#8F8A84]/10 text-[#D8D3CA] decoration-[#767069]')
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

  // Container-scoped jump-to-highlight (never scrolls outer window!) + reset scroll on 0-finding case switch
  useEffect(() => {
    if (!selectedFindingId) {
      if (leftRef.current) leftRef.current.scrollTop = 0;
      if (rightRef.current) rightRef.current.scrollTop = 0;
      return;
    }

    const scrollContainerToAnchor = (container: HTMLDivElement | null) => {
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
      scrollContainerToAnchor(leftRef.current);
      scrollContainerToAnchor(rightRef.current);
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
    <div className="flex flex-col h-full min-h-0 bg-[#100E0C]">
      {/* Thin 42px transcript utility strip */}
      <div className="h-[42px] shrink-0 px-4 border-b border-[#25211C] bg-[#0C0A08] flex items-center justify-between gap-3">
        <div className="relative flex items-center flex-1 max-w-[280px]">
          <MagnifyingGlass
            size={14}
            weight="regular"
            className="absolute left-2.5 text-[#767069] pointer-events-none"
          />
          <input
            id="transcript-search"
            name="transcript-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search transcripts..."
            aria-label="Search deposition transcripts"
            className={cn(
              'w-full h-7 pl-8 rounded-[5px] bg-[#141210] border border-[#26221D] focus:border-[#C9A45A] text-[12.5px] text-[#F2EFE9] placeholder:text-[#6E6860] outline-none',
              searchQuery ? 'pr-12' : 'pr-3'
            )}
          />
          {searchQuery && (
            <div className="absolute right-1.5 flex items-center gap-1">
              <span className="font-mono text-[11px] tabular-nums text-[#9A948B]">
                {searchHits}
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="p-0.5 text-[#7D776F] hover:text-[#F2EFE9]"
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center gap-3 mr-2 text-[12px] text-[#8E8880]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E55353]" />
              Direct
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#DDA032]" />
              Inferential
            </span>
          </div>

          {totalObjections > 0 && (
            <button
              type="button"
              onClick={() => setShowObjections((v) => !v)}
              className="btn-tactile h-7 px-2 rounded-[5px] text-[12px] font-medium text-[#9A948B] hover:text-[#F2EFE9] hover:bg-[#171411] flex items-center gap-1.5"
            >
              {showObjections ? <Eye size={13} /> : <EyeSlash size={13} />}
              <span>
                {showObjections ? 'Objections' : `${totalObjections} hidden`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSyncScroll((v) => !v)}
            className={cn(
              'btn-tactile h-7 px-2 rounded-[5px] text-[12px] font-medium flex items-center gap-1.5',
              syncScroll
                ? 'text-[#D6D0C6] bg-[#181512] border border-[#2C2721]'
                : 'text-[#7D776F] hover:text-[#F2EFE9] hover:bg-[#171411]'
            )}
          >
            {syncScroll ? <LinkSimple size={13} /> : <LinkBreak size={13} />}
            <span className="hidden md:inline">Sync scroll</span>
          </button>
        </div>
      </div>

      {/* Dual synchronized columns */}
      {isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-[#8F8A84] p-8">
          <div className="h-5 w-5 rounded-full border-2 border-[#2C2722] border-t-[#C9A45A] animate-spin" />
          <p className="text-[13px] text-[#B5AFA7]">
            Verifying verbatim witness spans and interval tolerances...
          </p>
        </div>
      ) : transcript1 && transcript2 ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#24201C]">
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
        <div className="flex-1 flex items-center justify-center text-[14px] text-[#8F8A84]">
          Load two deposition transcripts to begin review.
        </div>
      )}
    </div>
  );
}
