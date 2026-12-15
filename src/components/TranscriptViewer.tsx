'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CaretDown,
  CaretUp,
  Eye,
  EyeSlash,
  FileText,
  LinkBreak,
  LinkSimple,
  MagnifyingGlass,
  ShieldWarning,
  X,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type {
  AnalyzedFinding,
  ContradictionType,
  ParsedTranscript,
  TranscriptLine,
} from '@/engine/types';
import { cn } from '@/lib/cn';

export interface TranscriptViewerProps {
  transcript1: ParsedTranscript | null;
  transcript2: ParsedTranscript | null;
  /** Active findings highlighted across both transcripts (Direct & Inferential). */
  findings: AnalyzedFinding[];
  /** Optional suppressed findings so selecting a quarantined item also scrolls & highlights it. */
  suppressedFindings?: AnalyzedFinding[];
  selectedFindingId: string | null;
  /** Optional monotonically increasing counter to force re-centering on repeated clicks. */
  scrollTrigger?: number;
  isLoading?: boolean;
  onSelectFinding: (findingId: string | null) => void;
}

interface LineSpanMatch {
  start: number;
  end: number;
  finding: AnalyzedFinding;
  orderNumber: number | null;
}

interface RenderedSegment {
  text: string;
  start: number;
  end: number;
  finding: AnalyzedFinding | null;
  orderNumber: number | null;
  isSearchMatch: boolean;
}

const PAGE_MARKER_LINE_RE =
  /^\s*(?:[-=*\[\s]{0,6})(?:PAGE|Pg\.?)\s+\d{1,5}(?:\s+(?:OF|\/)\s+\d{1,5})?(?:[-=*\]\s]{0,6})$/i;

function getLineCleanOffset(line: TranscriptLine): number {
  const trimmedEndLen = line.rawText.trimEnd().length;
  const candidate = trimmedEndLen - line.cleanText.length;
  if (candidate >= 0 && line.rawText.slice(candidate, trimmedEndLen) === line.cleanText) {
    return line.charStart + candidate;
  }
  const idx = line.rawText.indexOf(line.cleanText);
  return line.charStart + (idx >= 0 ? idx : 0);
}

function findSearchRanges(text: string, query: string): Array<{ start: number; end: number }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const ranges: Array<{ start: number; end: number }> = [];
  let cursor = 0;

  while (cursor < haystack.length) {
    const found = haystack.indexOf(needle, cursor);
    if (found === -1) break;
    ranges.push({ start: found, end: found + needle.length });
    cursor = found + needle.length;
  }

  return ranges;
}

function findingPriority(
  finding: AnalyzedFinding,
  selectedFindingId: string | null,
): number {
  let score = finding.confidence.finalScore;
  if (finding.id === selectedFindingId) score += 10_000;
  if (finding.finalType === 'DIRECT') score += 500;
  else if (finding.finalType === 'INFERENTIAL') score += 250;
  return score;
}

function buildLineSegments(
  text: string,
  spanMatches: LineSpanMatch[],
  searchRanges: Array<{ start: number; end: number }>,
  selectedFindingId: string | null,
): RenderedSegment[] {
  if (text.length === 0) return [];
  if (spanMatches.length === 0 && searchRanges.length === 0) {
    return [
      {
        text,
        start: 0,
        end: text.length,
        finding: null,
        orderNumber: null,
        isSearchMatch: false,
      },
    ];
  }

  const boundarySet = new Set<number>([0, text.length]);
  for (const span of spanMatches) {
    boundarySet.add(span.start);
    boundarySet.add(span.end);
  }
  for (const range of searchRanges) {
    boundarySet.add(range.start);
    boundarySet.add(range.end);
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  const segments: RenderedSegment[] = [];

  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end <= start) continue;

    let bestSpan: LineSpanMatch | null = null;
    let bestPriority = -1;

    for (const span of spanMatches) {
      if (span.start <= start && span.end >= end) {
        const prio = findingPriority(span.finding, selectedFindingId);
        if (prio > bestPriority) {
          bestPriority = prio;
          bestSpan = span;
        }
      }
    }

    const isSearchMatch = searchRanges.some(
      (range) => range.start <= start && range.end >= end,
    );

    segments.push({
      text: text.slice(start, end),
      start,
      end,
      finding: bestSpan?.finding ?? null,
      orderNumber: bestSpan?.orderNumber ?? null,
      isSearchMatch,
    });
  }

  return segments;
}

function getBadgeLabel(type: ContradictionType): string {
  switch (type) {
    case 'DIRECT':
      return 'DIRECT';
    case 'INFERENTIAL':
      return 'INFERENTIAL';
    case 'FALSE_POSITIVE':
      return 'SUPPRESSED';
  }
}

function getHighlightClasses(
  type: ContradictionType,
  isSelected: boolean,
): string {
  if (type === 'DIRECT') {
    return isSelected
      ? 'bg-[#EF4444]/[0.25] text-[#FEE2E2] decoration-[#F87171] underline decoration-2 underline-offset-[3px] ring-1 ring-[#EF4444]/85 shadow-[0_0_22px_rgba(239,68,68,0.28)]'
      : 'bg-[#EF4444]/[0.13] text-[#FDE8E8] decoration-[#EF4444]/85 underline decoration-2 underline-offset-[3px] hover:bg-[#EF4444]/[0.22]';
  }
  if (type === 'INFERENTIAL') {
    return isSelected
      ? 'bg-[#F59E0B]/[0.24] text-[#FEF3C7] decoration-[#FBBF24] underline decoration-2 underline-offset-[3px] ring-1 ring-[#F59E0B]/85 shadow-[0_0_22px_rgba(245,158,11,0.26)]'
      : 'bg-[#F59E0B]/[0.12] text-[#FEF3C7] decoration-[#F59E0B]/85 underline decoration-2 underline-offset-[3px] hover:bg-[#F59E0B]/[0.20]';
  }
  return isSelected
    ? 'bg-[#94A3B8]/[0.22] text-[#F1F5F9] decoration-[#94A3B8] underline decoration-2 underline-offset-[3px] ring-1 ring-[#94A3B8]/75'
    : 'bg-[#94A3B8]/[0.11] text-[#E2E8F0] decoration-[#94A3B8]/75 underline decoration-1 underline-offset-[3px]';
}

function getAnchorPillClasses(type: ContradictionType): string {
  if (type === 'DIRECT') {
    return 'border-[#EF4444]/60 bg-[#260D12]/95 text-[#FCA5A5] shadow-[0_0_16px_-3px_rgba(239,68,68,0.55)] citation-pulse-direct';
  }
  if (type === 'INFERENTIAL') {
    return 'border-[#F59E0B]/60 bg-[#241A09]/95 text-[#FDE68A] shadow-[0_0_16px_-3px_rgba(245,158,11,0.5)] citation-pulse-inferential';
  }
  return 'border-[#94A3B8]/50 bg-[#151B26]/95 text-[#CBD5E1] citation-pulse-slate';
}

function getPulseClass(type: ContradictionType): string {
  if (type === 'DIRECT') return 'citation-pulse-direct';
  if (type === 'INFERENTIAL') return 'citation-pulse-inferential';
  return 'citation-pulse-slate';
}

interface TranscriptPaneProps {
  side: 1 | 2;
  transcript: ParsedTranscript | null;
  findingsToHighlight: AnalyzedFinding[];
  orderNumberMap: Map<string, number>;
  selectedFindingId: string | null;
  pulseKey: number;
  searchQuery: string;
  showObjections: boolean;
  isLoading: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSelectFinding: (findingId: string | null) => void;
  registerFindingNode: (key: string, node: HTMLElement | null) => void;
}

function TranscriptPane({
  side,
  transcript,
  findingsToHighlight,
  orderNumberMap,
  selectedFindingId,
  pulseKey,
  searchQuery,
  showObjections,
  isLoading,
  scrollContainerRef,
  onScroll,
  onSelectFinding,
  registerFindingNode,
}: TranscriptPaneProps) {
  const [expandedObjections, setExpandedObjections] = useState<Set<string>>(() => new Set());

  const toggleSingleObjection = useCallback((key: string) => {
    setExpandedObjections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // Precompute per-line highlight spans and track the FIRST line index for each finding anchor
  const { lineMatchesMap, firstLineForFinding } = useMemo(() => {
    const map = new Map<number, LineSpanMatch[]>();
    const firstLine = new Map<string, number>();

    if (!transcript) {
      return { lineMatchesMap: map, firstLineForFinding: firstLine };
    }

    for (let idx = 0; idx < transcript.lines.length; idx += 1) {
      const line = transcript.lines[idx];
      if (line.cleanText.length === 0) continue;
      if (line.role !== 'ANSWER' && line.role !== 'NARRATIVE') continue;

      const lineCleanStart = getLineCleanOffset(line);
      const lineCleanEnd = lineCleanStart + line.cleanText.length;

      for (const finding of findingsToHighlight) {
        const grounding = side === 1 ? finding.t1Grounding : finding.t2Grounding;
        if (
          grounding.matchType === 'UNGROUNDED' ||
          grounding.charEnd <= grounding.charStart ||
          grounding.charEnd <= lineCleanStart ||
          grounding.charStart >= lineCleanEnd
        ) {
          continue;
        }

        const segStart = Math.max(0, grounding.charStart - lineCleanStart);
        const segEnd = Math.min(line.cleanText.length, grounding.charEnd - lineCleanStart);

        if (segEnd > segStart) {
          const entry: LineSpanMatch = {
            start: segStart,
            end: segEnd,
            finding,
            orderNumber: orderNumberMap.get(finding.id) ?? null,
          };
          const existing = map.get(idx);
          if (existing) {
            existing.push(entry);
          } else {
            map.set(idx, [entry]);
          }
          if (!firstLine.has(finding.id)) {
            firstLine.set(finding.id, idx);
          }
        }
      }
    }

    return { lineMatchesMap: map, firstLineForFinding: firstLine };
  }, [transcript, findingsToHighlight, side, orderNumberMap]);

  const seenQuestionTurns = new Set<string>();
  const seenAnswerTurns = new Set<string>();

  const paneTitle =
    transcript?.metadata.title || (side === 1 ? 'Deposition 1' : 'Deposition 2');
  const paneDate = transcript?.metadata.depositionDate ?? null;
  const totalTurns = transcript?.totalTurns ?? 0;
  const totalObjections = transcript?.totalObjections ?? 0;

  return (
    <div className="obsidian-card flex h-[540px] xl:h-[680px] flex-col overflow-hidden rounded-2xl">
      {/* Sticky Pane Header */}
      <div className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0C1018]/95 px-4 py-3 backdrop-blur-xl">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex shrink-0 items-center rounded border border-[#D6B26E]/30 bg-[#D6B26E]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#E5C585]">
              DEP {side}
            </span>
            <h3 className="truncate font-serif text-[15px] font-medium text-[#EDE9DF]">
              {paneTitle}
            </h3>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-[#8B95A9] tabular-nums">
            {paneDate && <span className="text-[#B6C0D2]">{paneDate}</span>}
            {paneDate && <span className="text-[#414B60]">·</span>}
            <span>{totalTurns} Q&amp;A turns</span>
            {totalObjections > 0 && (
              <>
                <span className="text-[#414B60]">·</span>
                <span className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.25 text-[10px] text-[#94A3B8]">
                  <ShieldWarning size={11} weight="duotone" className="text-[#D6B26E]/80" />
                  <span>{totalObjections} objection{totalObjections === 1 ? '' : 's'} isolated</span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Transcript Body */}
      <div
        ref={scrollContainerRef}
        onScroll={onScroll}
        className="obsidian-scroll relative flex-1 overflow-y-auto px-2 py-3 sm:px-3"
      >
        {isLoading && !transcript ? (
          <div className="space-y-3 p-3">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="flex gap-3">
                <div className="h-4 w-10 shrink-0 animate-pulse rounded bg-white/[0.05]" />
                <div
                  className="h-4 animate-pulse rounded bg-white/[0.05]"
                  style={{ width: `${62 + ((idx * 17) % 32)}%` }}
                />
              </div>
            ))}
          </div>
        ) : !transcript ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-[13px] text-[#667085]">
            No transcript loaded for Deposition {side}.
          </div>
        ) : (
          <div className="space-y-0.5">
            {transcript.lines.map((line, lineIdx) => {
              const lineKey = `${side}-${lineIdx}-${line.charStart}`;
              const marginLabel =
                line.pageNumber !== null
                  ? `P${line.pageNumber}:L${line.lineNumber}`
                  : `L${line.lineNumber}`;

              // Blank separator lines
              if (line.cleanText.length === 0) {
                return <div key={lineKey} className="h-2.5" aria-hidden="true" />;
              }

              // Page header divider lines (e.g., "--- Page 14 ---")
              if (line.role === 'HEADER' && PAGE_MARKER_LINE_RE.test(line.cleanText)) {
                return (
                  <div
                    key={lineKey}
                    className="my-3 flex items-center gap-3 px-2 py-1"
                  >
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#D6B26E]/25 to-white/[0.06]" />
                    <span className="rounded border border-[#D6B26E]/25 bg-[#D6B26E]/[0.07] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#D6B26E]">
                      {line.pageNumber !== null ? `Page ${line.pageNumber}` : line.cleanText}
                    </span>
                    <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#D6B26E]/25 to-white/[0.06]" />
                  </div>
                );
              }

              // Counsel Objections (dimmed & collapsible)
              if (line.role === 'OBJECTION') {
                const isExpanded = showObjections || expandedObjections.has(lineKey);
                const searchRanges = isExpanded
                  ? findSearchRanges(line.cleanText, searchQuery)
                  : [];
                const segments = isExpanded
                  ? buildLineSegments(line.cleanText, [], searchRanges, selectedFindingId)
                  : [];

                return (
                  <div
                    key={lineKey}
                    className="group flex items-start gap-2.5 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.02]"
                  >
                    <span className="w-[62px] shrink-0 select-none border-r border-white/[0.05] pr-2.5 pt-0.5 text-right font-mono text-[10.5px] text-[#4E586E] tabular-nums">
                      {marginLabel}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSingleObjection(lineKey)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#344056]/70 bg-[#121723]/80 px-2 py-0.5 font-mono text-[10px] text-[#8E99B0] transition-colors hover:border-[#D6B26E]/35 hover:text-[#CBD5E1]"
                        >
                          <ShieldWarning
                            size={11}
                            weight="duotone"
                            className="text-[#94A3B8]"
                          />
                          <span>Counsel Objection · Excluded from Witness Spans</span>
                          {isExpanded ? (
                            <CaretUp size={10} weight="bold" />
                          ) : (
                            <CaretDown size={10} weight="bold" />
                          )}
                        </button>
                      </div>
                      {isExpanded && (
                        <p className="mt-1 border-l-2 border-[#334057] pl-2.5 text-[12.5px] italic leading-relaxed text-[#7C879E]">
                          {segments.map((seg, segIdx) =>
                            seg.isSearchMatch ? (
                              <mark
                                key={segIdx}
                                className="rounded-[3px] bg-[#D6B26E]/25 px-0.5 text-[#F8E7C1] ring-1 ring-[#D6B26E]/45"
                              >
                                {seg.text}
                              </mark>
                            ) : (
                              <span key={segIdx}>{seg.text}</span>
                            ),
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                );
              }

              // Header or Colloquy metadata lines
              if (line.role === 'HEADER' || line.role === 'COLLOQUY') {
                const searchRanges = findSearchRanges(line.cleanText, searchQuery);
                const segments = buildLineSegments(
                  line.cleanText,
                  [],
                  searchRanges,
                  selectedFindingId,
                );

                return (
                  <div
                    key={lineKey}
                    className={cn(
                      'flex items-start gap-2.5 rounded-md px-2 py-1',
                      line.role === 'HEADER' && 'bg-white/[0.015]',
                    )}
                  >
                    <span className="w-[62px] shrink-0 select-none border-r border-white/[0.05] pr-2.5 pt-0.5 text-right font-mono text-[10.5px] text-[#4A5368] tabular-nums">
                      {marginLabel}
                    </span>
                    <p
                      className={cn(
                        'min-w-0 flex-1 text-[12.5px] leading-relaxed',
                        line.role === 'HEADER'
                          ? 'font-medium tracking-wide text-[#95A0B5]'
                          : 'italic text-[#758096]',
                      )}
                    >
                      {segments.map((seg, segIdx) =>
                        seg.isSearchMatch ? (
                          <mark
                            key={segIdx}
                            className="rounded-[3px] bg-[#D6B26E]/25 px-0.5 text-[#F8E7C1] ring-1 ring-[#D6B26E]/45"
                          >
                            {seg.text}
                          </mark>
                        ) : (
                          <span key={segIdx}>{seg.text}</span>
                        ),
                      )}
                    </p>
                  </div>
                );
              }

              // Question lines
              if (line.role === 'QUESTION') {
                const isFirstQuestionLine =
                  !line.turnId || !seenQuestionTurns.has(line.turnId);
                if (line.turnId) seenQuestionTurns.add(line.turnId);

                const searchRanges = findSearchRanges(line.cleanText, searchQuery);
                const segments = buildLineSegments(
                  line.cleanText,
                  [],
                  searchRanges,
                  selectedFindingId,
                );

                return (
                  <div
                    key={lineKey}
                    className={cn(
                      'flex items-start gap-2.5 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.018]',
                      isFirstQuestionLine && 'mt-2',
                    )}
                  >
                    <span className="w-[62px] shrink-0 select-none border-r border-white/[0.05] pr-2.5 pt-0.5 text-right font-mono text-[10.5px] text-[#556077] tabular-nums">
                      {marginLabel}
                    </span>
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {isFirstQuestionLine ? (
                        <span className="mt-0.5 inline-flex h-5 w-6 shrink-0 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04] font-mono text-[10.5px] font-semibold text-[#9BA4B5]">
                          Q
                        </span>
                      ) : (
                        <span className="w-6 shrink-0" aria-hidden="true" />
                      )}
                      <p className="min-w-0 flex-1 text-[13.5px] font-medium leading-[1.65] text-[#B8C2D4]">
                        {segments.map((seg, segIdx) =>
                          seg.isSearchMatch ? (
                            <mark
                              key={segIdx}
                              className="rounded-[3px] bg-[#D6B26E]/25 px-0.5 text-[#F8E7C1] ring-1 ring-[#D6B26E]/45"
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <span key={segIdx}>{seg.text}</span>
                          ),
                        )}
                      </p>
                    </div>
                  </div>
                );
              }

              // Witness ANSWER or NARRATIVE lines (with Exact Verified Span Highlighting!)
              const isFirstAnswerLine =
                line.role === 'ANSWER' && (!line.turnId || !seenAnswerTurns.has(line.turnId));
              if (line.role === 'ANSWER' && line.turnId) {
                seenAnswerTurns.add(line.turnId);
              }

              const spanMatches = lineMatchesMap.get(lineIdx) ?? [];
              const searchRanges = findSearchRanges(line.cleanText, searchQuery);
              const segments = buildLineSegments(
                line.cleanText,
                spanMatches,
                searchRanges,
                selectedFindingId,
              );

              const selectedFindingOnThisLine =
                selectedFindingId !== null
                  ? (spanMatches.find((m) => m.finding.id === selectedFindingId) ?? null)
                  : null;
              const isSelectedAnchorLine =
                selectedFindingOnThisLine !== null &&
                firstLineForFinding.get(selectedFindingOnThisLine.finding.id) === lineIdx;

              const attachedRefFindings = new Set<string>();

              return (
                <div
                  key={lineKey}
                  className={cn(
                    'relative flex items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors',
                    selectedFindingOnThisLine
                      ? selectedFindingOnThisLine.finding.finalType === 'DIRECT'
                        ? 'bg-[#EF4444]/[0.06]'
                        : selectedFindingOnThisLine.finding.finalType === 'INFERENTIAL'
                          ? 'bg-[#F59E0B]/[0.06]'
                          : 'bg-[#94A3B8]/[0.05]'
                      : 'hover:bg-white/[0.02]',
                  )}
                >
                  <span
                    className={cn(
                      'w-[62px] shrink-0 select-none border-r pr-2.5 pt-0.5 text-right font-mono text-[10.5px] tabular-nums',
                      selectedFindingOnThisLine
                        ? 'border-[#D6B26E]/45 text-[#E5C585] font-medium'
                        : 'border-white/[0.05] text-[#5B667D]',
                    )}
                  >
                    {marginLabel}
                  </span>

                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    {line.role === 'ANSWER' ? (
                      isFirstAnswerLine ? (
                        <span className="mt-0.5 inline-flex h-5 w-6 shrink-0 items-center justify-center rounded border border-[#D6B26E]/30 bg-[#D6B26E]/[0.11] font-mono text-[10.5px] font-semibold text-[#D6B26E]">
                          A
                        </span>
                      ) : (
                        <span className="w-6 shrink-0" aria-hidden="true" />
                      )
                    ) : null}

                    <div className="min-w-0 flex-1">
                      {/* Sleek Floating Citation Anchor Badge when Selected */}
                      {isSelectedAnchorLine && selectedFindingOnThisLine && (
                        <motion.div
                          key={`anchor-${selectedFindingOnThisLine.finding.id}-${pulseKey}`}
                          initial={{ opacity: 0, y: -4, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ duration: 0.2, ease: 'easeOut' }}
                          className="mb-1.5 flex flex-wrap items-center gap-1.5"
                        >
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider tabular-nums',
                              getAnchorPillClasses(selectedFindingOnThisLine.finding.finalType),
                            )}
                          >
                            {selectedFindingOnThisLine.orderNumber !== null && (
                              <span>#{selectedFindingOnThisLine.orderNumber}</span>
                            )}
                            {selectedFindingOnThisLine.orderNumber !== null && (
                              <span className="opacity-50">·</span>
                            )}
                            <span>
                              {getBadgeLabel(selectedFindingOnThisLine.finding.finalType)}
                            </span>
                            <span className="opacity-50">·</span>
                            <span>
                              {selectedFindingOnThisLine.finding.confidence.finalScore}%
                            </span>
                          </span>
                          <span className="truncate font-mono text-[10px] text-[#8B95A9]">
                            {side === 1
                              ? selectedFindingOnThisLine.finding.t1Grounding.citation
                              : selectedFindingOnThisLine.finding.t2Grounding.citation}
                          </span>
                        </motion.div>
                      )}

                      <p className="text-[13.5px] leading-[1.7] text-[#EDE9DF]">
                        {segments.map((seg, segIdx) => {
                          if (!seg.finding) {
                            return seg.isSearchMatch ? (
                              <mark
                                key={segIdx}
                                className="rounded-[3px] bg-[#D6B26E]/25 px-0.5 text-[#F8E7C1] ring-1 ring-[#D6B26E]/45"
                              >
                                {seg.text}
                              </mark>
                            ) : (
                              <span key={segIdx}>{seg.text}</span>
                            );
                          }

                          const finding = seg.finding;
                          const isSelected = finding.id === selectedFindingId;
                          const shouldAttachRef =
                            firstLineForFinding.get(finding.id) === lineIdx &&
                            !attachedRefFindings.has(finding.id);
                          if (shouldAttachRef) {
                            attachedRefFindings.add(finding.id);
                          }

                          return (
                            <mark
                              key={`${segIdx}-${isSelected ? pulseKey : 0}`}
                              ref={
                                shouldAttachRef
                                  ? (node) => registerFindingNode(`t${side}-${finding.id}`, node)
                                  : undefined
                              }
                              role="button"
                              tabIndex={0}
                              title={`${getBadgeLabel(finding.finalType)} · ${finding.confidence.finalScore}% — ${finding.topic}`}
                              onClick={() => onSelectFinding(finding.id)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onSelectFinding(finding.id);
                                }
                              }}
                              className={cn(
                                'cursor-pointer rounded-[4px] px-0.5 py-[1px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]',
                                getHighlightClasses(finding.finalType, isSelected),
                                isSelected && getPulseClass(finding.finalType),
                                seg.isSearchMatch && 'outline outline-1 outline-[#D6B26E]',
                              )}
                            >
                              {seg.text}
                            </mark>
                          );
                        })}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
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
  const [pulseKey, setPulseKey] = useState(0);

  const pane1Ref = useRef<HTMLDivElement | null>(null);
  const pane2Ref = useRef<HTMLDivElement | null>(null);
  const findingNodeRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Loop-safe requestAnimationFrame sync scroll coordination
  const syncSourceRef = useRef<1 | 2 | null>(null);
  const syncRafRef = useRef<number | null>(null);
  const programmaticJumpUntilRef = useRef<number>(0);

  const registerFindingNode = useCallback((key: string, node: HTMLElement | null) => {
    if (node) {
      findingNodeRefs.current.set(key, node);
    } else {
      findingNodeRefs.current.delete(key);
    }
  }, []);

  // Build list of findings to highlight: all active findings + selected suppressed finding (if any)
  const { findingsToHighlight, orderNumberMap, selectedFinding } = useMemo(() => {
    const orderMap = new Map<string, number>();
    findings.forEach((item, index) => {
      orderMap.set(item.id, index + 1);
    });

    const combined: AnalyzedFinding[] = [...findings];
    let currentSelected: AnalyzedFinding | null =
      findings.find((item) => item.id === selectedFindingId) ?? null;

    if (!currentSelected && selectedFindingId) {
      const suppressedMatch =
        suppressedFindings.find((item) => item.id === selectedFindingId) ?? null;
      if (suppressedMatch) {
        currentSelected = suppressedMatch;
        combined.push(suppressedMatch);
      }
    }

    return {
      findingsToHighlight: combined,
      orderNumberMap: orderMap,
      selectedFinding: currentSelected,
    };
  }, [findings, suppressedFindings, selectedFindingId]);

  // Count total search hits across both transcripts
  const totalSearchHits = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return 0;

    const countInTranscript = (t: ParsedTranscript | null): number => {
      if (!t) return 0;
      let count = 0;
      for (const line of t.lines) {
        if (!line.cleanText) continue;
        if (line.role === 'OBJECTION' && !showObjections) continue;
        count += findSearchRanges(line.cleanText, q).length;
      }
      return count;
    };

    return countInTranscript(transcript1) + countInTranscript(transcript2);
  }, [transcript1, transcript2, searchQuery, showObjections]);

  const totalObjections =
    (transcript1?.totalObjections ?? 0) + (transcript2?.totalObjections ?? 0);

  // Bidirectional Smooth Scroll-to-Highlight when selectedFindingId or scrollTrigger changes
  useEffect(() => {
    if (!selectedFindingId) return;

    setPulseKey((prev) => prev + 1);
    // Pause proportional sync scroll during independent smooth jumps on both panes
    programmaticJumpUntilRef.current = performance.now() + 750;

    const rafId = window.requestAnimationFrame(() => {
      const node1 = findingNodeRefs.current.get(`t1-${selectedFindingId}`);
      const node2 = findingNodeRefs.current.get(`t2-${selectedFindingId}`);

      node1?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      node2?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [selectedFindingId, scrollTrigger]);

  // Cleanup any pending sync RAF on unmount
  useEffect(() => {
    return () => {
      if (syncRafRef.current !== null) {
        window.cancelAnimationFrame(syncRafRef.current);
      }
    };
  }, []);

  const handlePaneScroll = useCallback(
    (source: 1 | 2) => {
      if (!syncScroll) return;
      if (performance.now() < programmaticJumpUntilRef.current) return;
      if (syncSourceRef.current !== null && syncSourceRef.current !== source) return;

      const sourceEl = source === 1 ? pane1Ref.current : pane2Ref.current;
      const targetEl = source === 1 ? pane2Ref.current : pane1Ref.current;
      if (!sourceEl || !targetEl) return;

      const sourceMax = sourceEl.scrollHeight - sourceEl.clientHeight;
      const targetMax = targetEl.scrollHeight - targetEl.clientHeight;
      if (sourceMax <= 0 || targetMax <= 0) return;

      syncSourceRef.current = source;
      if (syncRafRef.current !== null) {
        window.cancelAnimationFrame(syncRafRef.current);
      }

      const ratio = sourceEl.scrollTop / sourceMax;
      syncRafRef.current = window.requestAnimationFrame(() => {
        targetEl.scrollTop = ratio * targetMax;
        window.requestAnimationFrame(() => {
          syncSourceRef.current = null;
        });
      });
    },
    [syncScroll],
  );

  return (
    <section
      data-no-print="true"
      aria-label="Synchronized deposition transcripts"
      className="no-print flex min-w-0 flex-col gap-3"
    >
      {/* Transcript Workbench Toolbar */}
      <div className="obsidian-card flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#D6B26E]/25 bg-[#D6B26E]/[0.09] text-[#D6B26E]">
            <FileText size={15} weight="duotone" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-serif text-[16px] font-medium text-[#EDE9DF]">
              Synchronized Transcripts
            </h2>
          </div>

          {selectedFinding && (
            <div className="hidden items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#141926] px-2.5 py-0.5 text-[11px] text-[#CBD5E1] md:inline-flex">
              <span className="truncate max-w-[180px] text-[#EDE9DF]">
                {selectedFinding.topic}
              </span>
              <button
                type="button"
                aria-label="Clear selected citation"
                onClick={() => onSelectFinding(null)}
                className="rounded-full p-0.5 text-[#9BA4B5] transition-colors hover:bg-white/[0.08] hover:text-[#EDE9DF]"
              >
                <X size={11} weight="bold" />
              </button>
            </div>
          )}
        </div>

        {/* Controls: Inline Search + Sync Scroll + Objections Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Live Search Input */}
          <div className="relative flex items-center">
            <MagnifyingGlass
              size={14}
              weight="regular"
              className="pointer-events-none absolute left-2.5 text-[#667085]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search both depositions..."
              aria-label="Search both deposition transcripts"
              className={cn(
                'h-8 w-[195px] sm:w-[230px] rounded-lg border border-white/[0.08] bg-[#090C12] pl-8 pr-16 text-[12px] text-[#EDE9DF] placeholder:text-[#5B657B] transition-colors',
                'focus:border-[#D6B26E]/45 focus:outline-none focus:ring-1 focus:ring-[#D6B26E]/35',
              )}
            />
            {searchQuery.trim().length > 0 && (
              <div className="absolute right-1.5 flex items-center gap-1">
                <span className="rounded bg-[#D6B26E]/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#E5C585] tabular-nums">
                  {totalSearchHits}
                </span>
                <button
                  type="button"
                  aria-label="Clear transcript search"
                  onClick={() => setSearchQuery('')}
                  className="rounded p-0.5 text-[#7D879B] transition-colors hover:text-[#EDE9DF]"
                >
                  <X size={12} weight="bold" />
                </button>
              </div>
            )}
          </div>

          {/* Sync Scroll Toggle */}
          <button
            type="button"
            onClick={() => setSyncScroll((prev) => !prev)}
            aria-pressed={syncScroll}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-all duration-150',
              syncScroll
                ? 'border-[#D6B26E]/40 bg-[#D6B26E]/[0.11] text-[#E5C585]'
                : 'border-white/[0.08] bg-[#0E131D] text-[#9BA4B5] hover:border-white/[0.16] hover:text-[#EDE9DF]',
            )}
          >
            {syncScroll ? (
              <LinkSimple size={14} weight="bold" className="text-[#D6B26E]" />
            ) : (
              <LinkBreak size={14} weight="regular" className="text-[#667085]" />
            )}
            <span>Sync Scroll</span>
          </button>

          {/* Show/Hide Objections Toggle */}
          <button
            type="button"
            onClick={() => setShowObjections((prev) => !prev)}
            aria-pressed={showObjections}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-all duration-150',
              showObjections
                ? 'border-white/[0.12] bg-[#141926] text-[#CBD5E1] hover:border-white/[0.2]'
                : 'border-white/[0.07] bg-[#0E131D] text-[#7D879B] hover:border-white/[0.15] hover:text-[#CBD5E1]',
            )}
          >
            {showObjections ? (
              <Eye size={14} weight="duotone" className="text-[#9BA4B5]" />
            ) : (
              <EyeSlash size={14} weight="regular" className="text-[#667085]" />
            )}
            <span>{showObjections ? 'Objections' : 'Objections Hidden'}</span>
            {totalObjections > 0 && (
              <span className="rounded bg-white/[0.06] px-1 font-mono text-[10px] text-[#9BA4B5] tabular-nums">
                {totalObjections}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Side-by-Side Dual Panes */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <TranscriptPane
          side={1}
          transcript={transcript1}
          findingsToHighlight={findingsToHighlight}
          orderNumberMap={orderNumberMap}
          selectedFindingId={selectedFindingId}
          pulseKey={pulseKey}
          searchQuery={searchQuery}
          showObjections={showObjections}
          isLoading={isLoading}
          scrollContainerRef={pane1Ref}
          onScroll={() => handlePaneScroll(1)}
          onSelectFinding={onSelectFinding}
          registerFindingNode={registerFindingNode}
        />
        <TranscriptPane
          side={2}
          transcript={transcript2}
          findingsToHighlight={findingsToHighlight}
          orderNumberMap={orderNumberMap}
          selectedFindingId={selectedFindingId}
          pulseKey={pulseKey}
          searchQuery={searchQuery}
          showObjections={showObjections}
          isLoading={isLoading}
          scrollContainerRef={pane2Ref}
          onScroll={() => handlePaneScroll(2)}
          onSelectFinding={onSelectFinding}
          registerFindingNode={registerFindingNode}
        />
      </div>
    </section>
  );
}
