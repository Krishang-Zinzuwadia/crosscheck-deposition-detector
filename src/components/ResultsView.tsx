'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { AnalysisReport, AnalyzedFinding, SampleCase } from '@/engine/types';
import { cn } from '@/lib/cn';
import { exampleCaseName } from '@/lib/examples';
import {
  depositionDate,
  isLocated,
  reportEngine,
  summarizeFindings,
  witnessName,
} from '@/lib/format';
import { OFFLINE_NOTICE_SHORT, SCORING_NOTE } from '@/lib/reportText';
import type { DismissedItem, Review } from '@/lib/review';
import { DismissedList } from '@/components/DismissedList';
import { FindingCard } from '@/components/FindingCard';
import { TranscriptPane, type TranscriptMark } from '@/components/TranscriptPane';
import { TextButton } from '@/components/ui';

interface ResultsViewProps {
  report: AnalysisReport;
  example: SampleCase | null;
  review: Review;
  onDismiss: (finding: AnalyzedFinding) => void;
  onRestore: (item: DismissedItem) => void;
  onOpenKeys: () => void;
  onNewComparison: () => void;
  /** Offered on example results when an AI key is available. */
  liveRerun: { label: string; run: () => void } | null;
}

function isDesktop(): boolean {
  return window.matchMedia('(min-width: 1024px)').matches;
}

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

export function ResultsView({
  report,
  example,
  review,
  onDismiss,
  onRestore,
  onOpenKeys,
  onNewComparison,
  liveRerun,
}: ResultsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(() => review.active[0]?.id ?? null);
  const [scrollToken, setScrollToken] = useState(0);
  const [dismissedOpen, setDismissedOpen] = useState(false);
  const transcriptsRef = useRef<HTMLElement | null>(null);

  const earlierDate = depositionDate(report.transcript1);
  const laterDate = depositionDate(report.transcript2);
  const engine = reportEngine(report);
  const isOffline = engine.kind === 'offline';
  const witness = witnessName(report, example?.witnessName);

  const marks = useMemo<TranscriptMark[]>(() => {
    const toMark = (f: AnalyzedFinding, number: number | null): TranscriptMark => ({
      findingId: f.id,
      number,
      // Anything in the dismissed group is shown in the dismissed grey.
      type: number === null ? 'FALSE_POSITIVE' : f.finalType,
      earlier: isLocated(f.t1Grounding)
        ? { start: f.t1Grounding.charStart, end: f.t1Grounding.charEnd }
        : null,
      later: isLocated(f.t2Grounding)
        ? { start: f.t2Grounding.charStart, end: f.t2Grounding.charEnd }
        : null,
    });
    const result = review.active.map((f, i) => toMark(f, i + 1));
    // A dismissed item is highlighted only while it is the one being looked at.
    const selectedDismissed = review.dismissed.find((d) => d.finding.id === selectedId);
    if (selectedDismissed) result.push(toMark(selectedDismissed.finding, null));
    return result;
  }, [review, selectedId]);

  /** Select a finding and scroll both transcripts to its passages. */
  const showFinding = useCallback((id: string, reveal: boolean) => {
    setSelectedId(id);
    setScrollToken((n) => n + 1);
    if (reveal && !isDesktop()) {
      transcriptsRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
  }, []);

  /** A highlight in the transcript was chosen: select its card and bring the card into view. */
  const selectFromTranscript = useCallback(
    (id: string) => {
      setSelectedId(id);
      setScrollToken((n) => n + 1);
      const isDismissed = review.dismissed.some((d) => d.finding.id === id);
      if (isDismissed) setDismissedOpen(true);
      window.requestAnimationFrame(() => {
        const el = document.getElementById(isDismissed ? `dismissed-${id}` : `finding-${id}`);
        el?.scrollIntoView({
          behavior: scrollBehavior(),
          block: isDesktop() ? 'nearest' : 'start',
        });
      });
    },
    [review.dismissed],
  );

  const handleDismiss = (finding: AnalyzedFinding) => {
    onDismiss(finding);
    if (selectedId === finding.id) {
      const next = review.active.find((f) => f.id !== finding.id);
      setSelectedId(next?.id ?? null);
      setScrollToken((n) => n + 1);
    }
  };

  /** Put a dismissed item back and take the reader to its card. */
  const handleRestore = (item: DismissedItem) => {
    onRestore(item);
    const id = item.finding.id;
    setSelectedId(id);
    setScrollToken((n) => n + 1);
    window.requestAnimationFrame(() => {
      document
        .getElementById(`finding-${id}`)
        ?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    });
  };

  const summary =
    isOffline && review.active.length === 0
      ? 'The offline check found no contradictions, but it may have missed some.'
      : summarizeFindings(review.active, review.dismissed.length);

  const allDismissedByReviewer =
    review.active.length === 0 && report.activeFindings.length > 0;

  return (
    <div className="lg:flex lg:h-[calc(100dvh-3.5rem)]">
      {/* Findings */}
      <section
        aria-label="Findings"
        className="pane-scroll lg:w-[45%] lg:min-w-[480px] lg:max-w-[760px] lg:overflow-y-auto lg:border-r lg:border-rule"
      >
        <div className="px-5 pb-12 pt-7 sm:px-8">
          <header>
            <p className="text-[15px] text-ink-2">
              {example ? (
                <>
                  <i className="font-serif text-[16px]">{exampleCaseName(example)}</i> ·{' '}
                  {example.caseNumber}
                </>
              ) : (
                'Deposition comparison'
              )}
            </p>
            <h1 className="mt-1 font-serif text-[30px] font-semibold leading-tight tracking-[-0.01em] text-ink">
              {witness}
            </h1>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[15px]">
              <dt className="text-muted">Earlier deposition</dt>
              <dd className="text-ink">{earlierDate}</dd>
              <dt className="text-muted">Later deposition</dt>
              <dd className="text-ink">
                {laterDate}
                {report.audit.elapsedBetweenDepositions && (
                  <span className="text-ink-2"> ({report.audit.elapsedBetweenDepositions})</span>
                )}
              </dd>
            </dl>
            <p className="mt-3 text-[14px] text-muted">
              {engine.label}. {SCORING_NOTE}
            </p>
          </header>

          {engine.kind === 'example' && (
            <div className="mt-5 border-l-2 border-rule-strong pl-4 text-[15px] leading-relaxed text-ink-2">
              <p>
                <span className="font-semibold text-ink">This is an example.</span> The depositions
                are samples, and the analysis was saved in advance so it opens instantly.
              </p>
              <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
                <TextButton onClick={onNewComparison}>Compare your own depositions</TextButton>
                {liveRerun && <TextButton onClick={liveRerun.run}>{liveRerun.label}</TextButton>}
              </p>
            </div>
          )}

          {isOffline && (
            <div
              role="status"
              className="mt-5 border-l-2 border-inferential pl-4 text-[15px] leading-relaxed text-ink-2"
            >
              <p className="text-[16px] font-semibold text-inferential">Offline check only</p>
              <p className="mt-1">{OFFLINE_NOTICE_SHORT}</p>
              <p className="mt-1.5">
                <TextButton onClick={onOpenKeys}>Enter an API key for this session</TextButton>
              </p>
            </div>
          )}

          <div className="mt-7 border-t border-rule pt-5">
            <p className="font-serif text-[21px] leading-snug text-ink">{summary}</p>
            {review.active.length > 0 && (
              <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
                <span className="font-semibold text-direct">Direct</span>: the answers cannot both
                be true as stated. <span className="font-semibold text-inferential">Inferential</span>
                : they conflict once you accept one everyday assumption.
              </p>
            )}
          </div>

          {review.active.length === 0 && (
            <div className="mt-5 max-w-[68ch] text-[16px] leading-relaxed text-ink-2">
              {allDismissedByReviewer ? (
                <p>You have dismissed every finding. Restore any of them from the list below.</p>
              ) : isOffline ? (
                <p>
                  The offline check only spots obvious contradictions, such as a flat “no” that
                  later becomes “yes”. Run a full analysis before relying on this result.
                </p>
              ) : review.dismissed.length > 0 ? (
                <p>
                  Nothing in these depositions rose to a contradiction. The apparent changes that
                  were checked are listed below with the reason each was dismissed.
                </p>
              ) : (
                <p>Nothing in these depositions rose to a contradiction.</p>
              )}
            </div>
          )}

          <ol
            className={cn(
              '-mx-5 mt-6 divide-y divide-rule sm:-mx-8',
              review.active.length > 0 && 'border-y border-rule',
            )}
          >
            {review.active.map((finding, index) => (
              <li key={finding.id}>
                <FindingCard
                  finding={finding}
                  number={index + 1}
                  selected={finding.id === selectedId}
                  earlierDate={earlierDate}
                  laterDate={laterDate}
                  onSelect={() => showFinding(finding.id, false)}
                  onShowInTranscript={() => showFinding(finding.id, true)}
                  onDismiss={() => handleDismiss(finding)}
                />
              </li>
            ))}
          </ol>

          <DismissedList
            items={review.dismissed}
            open={dismissedOpen}
            onOpenChange={setDismissedOpen}
            selectedId={selectedId}
            onRestore={handleRestore}
            onShowInTranscript={(id) => showFinding(id, true)}
          />
        </div>
      </section>

      {/* Transcripts */}
      <section
        ref={transcriptsRef}
        aria-label="Transcripts"
        className="scroll-mt-14 border-t border-rule lg:min-w-0 lg:flex-1 lg:border-t-0"
      >
        <TranscriptPane
          earlier={report.transcript1}
          later={report.transcript2}
          marks={marks}
          selectedId={selectedId}
          scrollToken={scrollToken}
          onSelect={selectFromTranscript}
        />
      </section>
    </div>
  );
}
