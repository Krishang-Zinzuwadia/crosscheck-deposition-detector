'use client';

import {
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { ContradictionType, ParsedTranscript, TranscriptLine } from '@/engine/types';
import { cn } from '@/lib/cn';
import { TYPE_LABEL, depositionDate } from '@/lib/format';
import { TYPE_HOVER, TYPE_MARK, TYPE_SWATCH, TYPE_WASH } from '@/components/typeStyles';

export interface TranscriptMark {
  findingId: string;
  /** Card number shown beside the passage; null for dismissed items. */
  number: number | null;
  type: ContradictionType;
  earlier: { start: number; end: number } | null;
  later: { start: number; end: number } | null;
}

interface TranscriptPaneProps {
  earlier: ParsedTranscript;
  later: ParsedTranscript;
  marks: TranscriptMark[];
  selectedId: string | null;
  /** Changes whenever the selected passages should be scrolled into view. */
  scrollToken: number;
  onSelect: (findingId: string) => void;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function TranscriptPane({
  earlier,
  later,
  marks,
  selectedId,
  scrollToken,
  onSelect,
}: TranscriptPaneProps) {
  const earlierRef = useRef<HTMLDivElement | null>(null);
  const laterRef = useRef<HTMLDivElement | null>(null);

  // Scroll each transcript (not the window) so the selected passage sits
  // about a third of the way down its column.
  useEffect(() => {
    if (!selectedId) return;
    const frame = window.requestAnimationFrame(() => {
      for (const column of [earlierRef.current, laterRef.current]) {
        if (!column) continue;
        const target = column.querySelector<HTMLElement>(
          `[data-mark-start="${CSS.escape(selectedId)}"]`,
        );
        if (!target) continue;
        const offset =
          target.getBoundingClientRect().top - column.getBoundingClientRect().top + column.scrollTop;
        column.scrollTo({
          top: Math.max(0, offset - column.clientHeight * 0.3),
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId, scrollToken]);

  // Legend entries for the highlight colours actually on screen. A numbered
  // FALSE_POSITIVE is one the reviewer restored; an unnumbered mark is the
  // dismissed item currently being looked at.
  const legend = useMemo(() => {
    const entries: { key: string; type: ContradictionType; label: string }[] = [];
    const has = (pred: (m: TranscriptMark) => boolean) => marks.some(pred);
    if (has((m) => m.number !== null && m.type === 'DIRECT'))
      entries.push({ key: 'direct', type: 'DIRECT', label: 'Direct' });
    if (has((m) => m.number !== null && m.type === 'INFERENTIAL'))
      entries.push({ key: 'inferential', type: 'INFERENTIAL', label: 'Inferential' });
    if (has((m) => m.number !== null && m.type === 'FALSE_POSITIVE'))
      entries.push({ key: 'restored', type: 'FALSE_POSITIVE', label: 'Restored' });
    if (has((m) => m.number === null))
      entries.push({ key: 'dismissed', type: 'FALSE_POSITIVE', label: 'Dismissed' });
    return entries;
  }, [marks]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-rule px-5 py-2.5 lg:px-6">
        <p className="text-[15px] text-ink-2">
          {marks.length > 0
            ? 'Highlighted passages are quoted in the findings. Select one to see its finding.'
            : 'Nothing is highlighted because no contradictions were found.'}
        </p>
        {legend.length > 0 && (
          <ul className="flex items-center gap-4 text-[14px] text-ink-2" aria-label="Highlight colours">
            {legend.map((entry) => (
              <li key={entry.key} className="flex items-center gap-1.5">
                <span aria-hidden="true" className={cn('h-3 w-3', TYPE_SWATCH[entry.type])} />
                {entry.label}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2 lg:grid-cols-1 lg:grid-rows-2 xl:grid-cols-2 xl:grid-rows-1">
        <TranscriptColumn
          heading="Earlier deposition"
          transcript={earlier}
          side="earlier"
          marks={marks}
          selectedId={selectedId}
          onSelect={onSelect}
          scrollRef={earlierRef}
          className="border-b border-rule md:border-r md:border-b-0 lg:border-r-0 lg:border-b xl:border-r xl:border-b-0"
        />
        <TranscriptColumn
          heading="Later deposition"
          transcript={later}
          side="later"
          marks={marks}
          selectedId={selectedId}
          onSelect={onSelect}
          scrollRef={laterRef}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface ColumnProps {
  heading: string;
  transcript: ParsedTranscript;
  side: 'earlier' | 'later';
  marks: TranscriptMark[];
  selectedId: string | null;
  onSelect: (findingId: string) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  className?: string;
}

interface Range {
  start: number;
  end: number;
  id: string;
  number: number | null;
  type: ContradictionType;
}

function TranscriptColumn({
  heading,
  transcript,
  side,
  marks,
  selectedId,
  onSelect,
  scrollRef,
  className,
}: ColumnProps) {
  const ranges = useMemo<Range[]>(
    () =>
      marks.flatMap((m) => {
        const r = side === 'earlier' ? m.earlier : m.later;
        return r ? [{ start: r.start, end: r.end, id: m.findingId, number: m.number, type: m.type }] : [];
      }),
    [marks, side],
  );
  const paginated = useMemo(
    () => transcript.lines.some((l) => l.pageNumber !== null),
    [transcript.lines],
  );

  return (
    <section aria-label={`${heading} transcript`} className={cn('flex min-h-0 flex-col', className)}>
      <header className="flex items-baseline justify-between gap-3 px-5 py-2.5 lg:px-6">
        <h2 className="text-[16px] font-semibold text-ink">{heading}</h2>
        <span className="text-[15px] text-ink-2">{depositionDate(transcript)}</span>
      </header>
      <div
        ref={scrollRef}
        className="pane-scroll h-[65vh] overflow-y-auto border-t border-rule bg-sheet px-2 py-4 sm:px-3 lg:h-auto lg:min-h-0 lg:flex-1"
      >
        {/* Keyed by index: line numbers repeat (title lines, page headers, each page restarts at 1). */}
        {transcript.lines.map((line, index) => (
          <TranscriptLineRow
            key={index}
            line={line}
            paginated={paginated}
            ranges={ranges}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}

/** Length of the leading margin number and indentation we hide (the gutter shows the number). */
function leadLength(line: TranscriptLine, paginated: boolean): number {
  if (paginated && line.pageNumber !== null) {
    const m = /^\s*(\d{1,3})\s+/.exec(line.rawText);
    if (m && Number(m[1]) === line.lineNumber) return m[0].length;
  }
  const ws = /^\s+/.exec(line.rawText);
  return ws ? ws[0].length : 0;
}

const PAGE_HEADER = /^page\s+\d+$/i;

function TranscriptLineRow({
  line,
  paginated,
  ranges,
  selectedId,
  onSelect,
}: {
  line: TranscriptLine;
  paginated: boolean;
  ranges: Range[];
  selectedId: string | null;
  onSelect: (findingId: string) => void;
}) {
  const lead = leadLength(line, paginated);
  const text = line.rawText.slice(lead);
  const trimmed = text.trim();

  if (!trimmed) return <div className="h-3" aria-hidden="true" />;

  if (line.role === 'HEADER') {
    if (PAGE_HEADER.test(trimmed)) {
      return (
        <div className="mb-2 mt-4 flex items-center gap-3 px-2 first:mt-0">
          <span className="text-[14px] font-semibold text-ink-2">{trimmed}</span>
          <span aria-hidden="true" className="h-px flex-1 bg-rule" />
        </div>
      );
    }
    return (
      <p className="mb-2 pr-2 pl-14 text-[15px] font-semibold leading-snug text-ink-2">{trimmed}</p>
    );
  }

  const textStart = line.charStart + lead;
  const textEnd = textStart + text.length;
  const content = renderSegments(text, textStart, textEnd, line.charStart, ranges, selectedId, onSelect);

  return (
    <div className="grid grid-cols-[2.25rem_1fr] gap-x-3 px-2">
      <span
        aria-hidden="true"
        className="select-none pt-[5px] text-right text-[13px] leading-[1.6] tabular-nums text-muted"
      >
        {line.lineNumber}
      </span>
      <p
        className={cn(
          'min-w-0 font-serif text-[16px] leading-[1.65] break-words',
          line.role === 'QUESTION' && 'text-ink-2',
          (line.role === 'ANSWER' || line.role === 'NARRATIVE') && 'text-ink',
          (line.role === 'OBJECTION' || line.role === 'COLLOQUY') && 'italic text-muted',
        )}
      >
        {content}
      </p>
    </div>
  );
}

function renderSegments(
  text: string,
  textStart: number,
  textEnd: number,
  lineStart: number,
  ranges: Range[],
  selectedId: string | null,
  onSelect: (id: string) => void,
): ReactNode {
  const hits = ranges
    .filter((r) => r.end > textStart && r.start < textEnd)
    .map((r) => ({
      ...r,
      s: Math.max(r.start, textStart) - textStart,
      e: Math.min(r.end, textEnd) - textStart,
      // The passage begins on this line (possibly inside the hidden margin).
      isFirstLine: r.start >= lineStart && r.start < textEnd,
      selected: r.id === selectedId,
    }))
    .sort((a, b) => a.s - b.s || Number(b.selected) - Number(a.selected));

  if (hits.length === 0) return text;

  // Resolve overlaps between findings: first come wins, unless the later one is selected.
  const resolved: typeof hits = [];
  for (const h of hits) {
    const prev = resolved[resolved.length - 1];
    if (!prev || h.s >= prev.e) resolved.push(h);
    else if (h.selected && !prev.selected) resolved[resolved.length - 1] = h;
  }

  const nodes: ReactNode[] = [];
  let cursor = 0;
  resolved.forEach((h, i) => {
    if (h.s > cursor) nodes.push(text.slice(cursor, h.s));
    const activate = () => onSelect(h.id);
    const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    };
    nodes.push(
      <mark
        key={`${h.id}-${i}`}
        data-mark-start={h.isFirstLine ? h.id : undefined}
        role="button"
        tabIndex={h.isFirstLine ? 0 : -1}
        title={h.number !== null ? `Finding ${h.number}: ${TYPE_LABEL[h.type]}` : 'Checked and dismissed'}
        onClick={activate}
        onKeyDown={onKeyDown}
        className={cn(
          'quote-mark cursor-pointer text-inherit transition-colors duration-150',
          h.selected ? TYPE_MARK[h.type] : cn(TYPE_WASH[h.type], TYPE_HOVER[h.type]),
        )}
      >
        {h.isFirstLine && h.number !== null && (
          <span className="mr-1 inline-block align-[0.3em] font-sans text-[11px] font-semibold not-italic text-ink-2">
            {h.number}
          </span>
        )}
        {text.slice(h.s, h.e)}
      </mark>,
    );
    cursor = h.e;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}
