'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Key } from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { AnalysisReport, AnalyzedFinding, HealthResponse, SampleCase } from '@/engine/types';
import { analyzeDepositions, describeError, fetchHealth, type DisplayError } from '@/lib/api';
import { findExampleByText } from '@/lib/examples';
import { engineName, plannedEngine, type SessionKeys } from '@/lib/format';
import { buildPlainTextReport } from '@/lib/reportText';
import {
  buildReview,
  forgetOldReportDecisions,
  reviewStorageKey,
  useReviewOverrides,
  writeOverrides,
  type DismissedItem,
} from '@/lib/review';
import { clearSavedSession, loadSavedSession, saveSession } from '@/lib/session';
import { AppHeader, ExportMenu } from '@/components/AppHeader';
import { ApiKeyDialog } from '@/components/ApiKeyDialog';
import type { DepositionInputValue } from '@/components/DepositionInput';
import { PrintReport } from '@/components/PrintReport';
import { ResultsView } from '@/components/ResultsView';
import { StartScreen, type RunningState } from '@/components/StartScreen';
import { Button } from '@/components/ui';

interface CrossCheckAppProps {
  examples: SampleCase[];
  initialHealth: HealthResponse;
}

const EMPTY_INPUT: DepositionInputValue = { text: '', file: null };

export function CrossCheckApp({ examples, initialHealth }: CrossCheckAppProps) {
  const [view, setView] = useState<'start' | 'results'>('start');
  const [earlier, setEarlier] = useState<DepositionInputValue>(EMPTY_INPUT);
  const [later, setLater] = useState<DepositionInputValue>(EMPTY_INPUT);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [openedExample, setOpenedExample] = useState<SampleCase | null>(null);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [error, setError] = useState<DisplayError | null>(null);
  const [health, setHealth] = useState<HealthResponse>(initialHealth);
  const [keys, setKeys] = useState<SessionKeys>({ anthropicKey: '', openAiKey: '' });
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => {
        // Keep the server-rendered values if the health check is unreachable.
      });
  }, []);

  const engine = plannedEngine(health, keys);

  // An example is shown as such whether it was opened from the list or its
  // text was pasted and the server answered from the saved analysis.
  const example = useMemo(() => {
    if (!report) return null;
    if (openedExample) return openedExample;
    if (report.audit.executionMode !== 'deterministic_replay') return null;
    return findExampleByText(examples, report.transcript1.rawText, report.transcript2.rawText);
  }, [report, openedExample, examples]);

  const storageKey = useMemo(() => reviewStorageKey(report, example), [report, example]);
  const { overrides, setOverride } = useReviewOverrides(storageKey);
  const review = useMemo(() => buildReview(report, overrides), [report, overrides]);

  // Bring back the last comparison in this tab after a reload. sessionStorage
  // is only readable in the browser, so this runs after the first render.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    forgetOldReportDecisions();
    const saved = loadSavedSession();
    if (!saved) return;
    setEarlier({ text: saved.earlier, file: null });
    setLater({ text: saved.later, file: null });
    setReport(saved.report);
    setOpenedExample(examples.find((e) => e.id === saved.exampleId) ?? null);
    setView('results');
  }, [examples]);

  // A comparison takes about a minute and is paid for: warn before leaving mid-way.
  const comparing = running?.kind === 'compare';
  useEffect(() => {
    if (!comparing) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the prompt only when returnValue is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [comparing]);

  const run = useCallback(
    async (texts: { earlier: string; later: string }, options: { example?: SampleCase }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const savedExample = options.example ?? null;

      setError(null);
      setRunning({
        kind: savedExample ? 'example' : 'compare',
        exampleId: savedExample?.id,
        startedAt: Date.now(),
      });

      try {
        const next = await analyzeDepositions(
          {
            transcript1: texts.earlier,
            transcript2: texts.later,
            // Examples open from their saved analysis; anything else runs live when a key exists.
            mode: savedExample ? 'replay' : 'auto',
            provider: savedExample ? 'auto' : engine.provider,
            caseId: savedExample?.id,
          },
          savedExample ? undefined : { anthropicKey: keys.anthropicKey, openAiKey: keys.openAiKey },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setReport(next);
        setOpenedExample(savedExample);
        setView('results');
        window.scrollTo({ top: 0 });
        const kept = saveSession({
          report: next,
          earlier: texts.earlier,
          later: texts.later,
          exampleId: savedExample?.id ?? null,
        });
        if (!kept && !savedExample) {
          toast(
            'This report could not be kept in this tab, so reloading or closing the page will lose it. Print it or copy it first.',
            { duration: 12000 },
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(describeError(err));
        setView('start');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setRunning(null);
        }
      }
    },
    [engine.provider, keys],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(null);
  }, []);

  const openExample = useCallback(
    (ex: SampleCase) => {
      setEarlier({ text: ex.transcript1, file: null });
      setLater({ text: ex.transcript2, file: null });
      void run({ earlier: ex.transcript1, later: ex.transcript2 }, { example: ex });
    },
    [run],
  );

  const compare = useCallback(() => {
    void run({ earlier: earlier.text, later: later.text }, {});
  }, [run, earlier.text, later.text]);

  const runExampleLive = useCallback(() => {
    if (!example) return;
    setEarlier({ text: example.transcript1, file: null });
    setLater({ text: example.transcript2, file: null });
    setView('start');
    window.scrollTo({ top: 0 });
    void run({ earlier: example.transcript1, later: example.transcript2 }, {});
  }, [example, run]);

  const goToStart = useCallback(() => {
    setView('start');
    window.scrollTo({ top: 0 });
  }, []);

  /** Clears the report, both depositions and the copy kept for this tab, with a short undo. */
  const newComparison = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(null);

    const previous = { report, openedExample, earlier, later, storageKey, overrides };
    const previousSaved = loadSavedSession();
    clearSavedSession();
    // Decisions about examples are kept across visits on purpose; your own are cleared.
    if (storageKey?.startsWith('report:')) writeOverrides(storageKey, {});

    setReport(null);
    setOpenedExample(null);
    setEarlier(EMPTY_INPUT);
    setLater(EMPTY_INPUT);
    setError(null);
    setView('start');
    window.scrollTo({ top: 0 });

    if (!previous.report) return;
    toast('Cleared for a new comparison', {
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          if (previous.storageKey) writeOverrides(previous.storageKey, previous.overrides);
          if (previousSaved) saveSession(previousSaved);
          setReport(previous.report);
          setOpenedExample(previous.openedExample);
          setEarlier(previous.earlier);
          setLater(previous.later);
          setView('results');
          window.scrollTo({ top: 0 });
        },
      },
    });
  }, [report, openedExample, earlier, later, storageKey, overrides]);

  const dismiss = useCallback(
    (finding: AnalyzedFinding) => {
      const previous = overrides[finding.id] ?? null;
      // A restored false positive goes back to CrossCheck's own dismissal.
      setOverride(finding.id, finding.finalType === 'FALSE_POSITIVE' ? null : 'dismissed');
      toast(`Dismissed “${finding.topic}”`, {
        duration: 8000,
        action: { label: 'Undo', onClick: () => setOverride(finding.id, previous) },
      });
    },
    [overrides, setOverride],
  );

  const restore = useCallback(
    ({ finding, dismissedBy }: DismissedItem) => {
      setOverride(finding.id, dismissedBy === 'reviewer' ? null : 'restored');
      toast(`Restored “${finding.topic}”`);
    },
    [setOverride],
  );

  const printReport = useCallback(() => {
    // Let the menu close before the print dialog takes a snapshot of the page.
    window.setTimeout(() => window.print(), 80);
  }, []);

  const copyReport = useCallback(async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(buildPlainTextReport(report, review, example));
      toast('Report copied as plain text');
    } catch {
      toast('Could not copy. Use “Print or save as PDF” instead.');
    }
  }, [report, review, example]);

  const keyButton = (
    <Button
      variant="quiet"
      onClick={() => setKeyDialogOpen(true)}
      aria-label={engine.usesSessionKey ? 'API key (one entered for this session)' : 'API key'}
    >
      <Key size={17} aria-hidden="true" />
      <span className="hidden sm:inline">
        {engine.usesSessionKey ? 'API key entered' : 'API key'}
      </span>
    </Button>
  );

  const liveRerun =
    example && engine.kind !== 'offline'
      ? {
          label: `Run a live analysis of this example with ${engineName(engine.kind)}`,
          run: runExampleLive,
        }
      : null;

  return (
    <>
      <div className="print:hidden">
        <AppHeader onHome={goToStart}>
          {view === 'results' && report ? (
            <>
              <Button variant="quiet" onClick={newComparison} aria-label="New comparison">
                <span className="sm:hidden">New</span>
                <span className="hidden sm:inline">New comparison</span>
              </Button>
              <ExportMenu onPrint={printReport} onCopy={() => void copyReport()} />
            </>
          ) : (
            <>
              {report && !running && (
                <Button variant="quiet" onClick={() => setView('results')}>
                  <span className="sm:hidden">Results</span>
                  <span className="hidden sm:inline">Back to results</span>
                </Button>
              )}
              {keyButton}
            </>
          )}
        </AppHeader>

        {view === 'results' && report ? (
          <ResultsView
            key={report.reportId}
            report={report}
            example={example}
            review={review}
            onDismiss={dismiss}
            onRestore={restore}
            onOpenKeys={() => setKeyDialogOpen(true)}
            onNewComparison={newComparison}
            liveRerun={liveRerun}
          />
        ) : (
          <StartScreen
            examples={examples}
            earlier={earlier}
            later={later}
            onEarlierChange={setEarlier}
            onLaterChange={setLater}
            onSwap={() => {
              setEarlier(later);
              setLater(earlier);
            }}
            engine={engine}
            running={running}
            error={error}
            onCompare={compare}
            onCancel={cancel}
            onOpenExample={openExample}
            onOpenKeys={() => setKeyDialogOpen(true)}
          />
        )}
      </div>

      {view === 'results' && report && (
        <PrintReport report={report} review={review} example={example} />
      )}

      <ApiKeyDialog
        open={keyDialogOpen}
        onOpenChange={setKeyDialogOpen}
        keys={keys}
        health={health}
        onSave={(next) => {
          setKeys(next);
          toast(
            next.anthropicKey || next.openAiKey
              ? 'Key will be used for this session only'
              : 'Session keys forgotten',
          );
        }}
      />
    </>
  );
}
