'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { toast } from 'sonner';
import { WarningCircle } from '@phosphor-icons/react';
import type {
  AnalysisReport,
  HealthResponse,
  SampleCase,
} from '@/engine/types';
import { analyzeDepositions, ApiClientError, fetchHealth } from '@/lib/api';
import { TopBar } from '@/components/TopBar';
import {
  FindingsQueue,
  type QueueSort,
  type QueueTab,
} from '@/components/FindingsQueue';
import { TranscriptViewer } from '@/components/TranscriptViewer';
import { FindingInspector } from '@/components/FindingInspector';
import { TranscriptInputModal } from '@/components/TranscriptInputModal';
import { PipelineAuditModal } from '@/components/PipelineAuditModal';
import { ExportBriefModal } from '@/components/ExportBriefModal';
import {
  SettingsModal,
  type SessionSettings,
} from '@/components/SettingsModal';

interface PersistedTriage {
  pinnedIds: string[];
  dismissedIds: string[];
  promotedIds: string[];
  notes: Record<string, string>;
}

const DEFAULT_SETTINGS: SessionSettings = {
  provider: 'auto',
  mode: 'auto',
  enableDefenseReconciler: true,
  openAiKey: '',
  anthropicKey: '',
  modelOverride: '',
};

function getTriageStorageKey(caseKey: string): string {
  return `crosscheck:triage:v1:${caseKey}`;
}

function loadTriage(caseKey: string): PersistedTriage {
  if (typeof window === 'undefined') {
    return { pinnedIds: [], dismissedIds: [], promotedIds: [], notes: {} };
  }
  try {
    const raw = window.localStorage.getItem(getTriageStorageKey(caseKey));
    if (!raw) return { pinnedIds: [], dismissedIds: [], promotedIds: [], notes: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedTriage>;
    return {
      pinnedIds: Array.isArray(parsed.pinnedIds) ? parsed.pinnedIds : [],
      dismissedIds: Array.isArray(parsed.dismissedIds) ? parsed.dismissedIds : [],
      promotedIds: Array.isArray(parsed.promotedIds) ? parsed.promotedIds : [],
      notes: parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {},
    };
  } catch {
    return { pinnedIds: [], dismissedIds: [], promotedIds: [], notes: {} };
  }
}

function saveTriage(caseKey: string, triage: PersistedTriage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getTriageStorageKey(caseKey), JSON.stringify(triage));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CrossCheckWorkbenchProps {
  initialCases: SampleCase[];
  initialReport: AnalysisReport;
  initialHealth: HealthResponse;
}

export function CrossCheckWorkbench({
  initialCases,
  initialReport,
  initialHealth,
}: CrossCheckWorkbenchProps) {
  const defaultCase = initialCases[0] ?? null;

  const [cases] = useState<SampleCase[]>(initialCases);
  const [health, setHealth] = useState<HealthResponse | null>(initialHealth);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(defaultCase?.id ?? null);
  const [isCustomTranscript, setIsCustomTranscript] = useState(false);

  const [transcript1, setTranscript1] = useState<string>(defaultCase?.transcript1 ?? '');
  const [transcript2, setTranscript2] = useState<string>(defaultCase?.transcript2 ?? '');

  const [report, setReport] = useState<AnalysisReport | null>(initialReport);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<QueueTab>('ALL');
  const [sortBy, setSortBy] = useState<QueueSort>('CONFIDENCE');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    initialReport.activeFindings[0]?.id ?? null
  );
  const [scrollTrigger, setScrollTrigger] = useState(0);
  const [suppressedOpen, setSuppressedOpen] = useState(false);

  const triageKey = isCustomTranscript ? 'custom' : activeCaseId ?? 'default';
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [promotedIds, setPromotedIds] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});

  const [settings, setSettings] = useState<SessionSettings>(DEFAULT_SETTINGS);

  const [inputModalOpen, setInputModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const activeCase = useMemo(
    () => (isCustomTranscript ? null : cases.find((c) => c.id === activeCaseId) ?? null),
    [cases, activeCaseId, isCustomTranscript]
  );

  useEffect(() => {
    fetchHealth()
      .then((h) => setHealth(h))
      .catch(() => {
        // Retain SSR health on transient failure
      });
  }, []);

  useEffect(() => {
    const saved = loadTriage(triageKey);
    setPinnedIds(new Set(saved.pinnedIds));
    setDismissedIds(new Set(saved.dismissedIds));
    setPromotedIds(new Set(saved.promotedIds));
    setNotes(saved.notes);
  }, [triageKey]);

  const persistTriage = useCallback(
    (
      nextPinned: Set<string>,
      nextDismissed: Set<string>,
      nextPromoted: Set<string>,
      nextNotes: Record<string, string>
    ) => {
      saveTriage(triageKey, {
        pinnedIds: Array.from(nextPinned),
        dismissedIds: Array.from(nextDismissed),
        promotedIds: Array.from(nextPromoted),
        notes: nextNotes,
      });
    },
    [triageKey]
  );

  const runAnalysis = useCallback(
    async (
      t1: string,
      t2: string,
      opts?: { caseId?: string; overrideSettings?: SessionSettings }
    ) => {
      const activeSettings = opts?.overrideSettings ?? settings;
      setIsAnalyzing(true);
      setErrorMessage(null);

      try {
        const nextReport = await analyzeDepositions(
          {
            transcript1: t1,
            transcript2: t2,
            mode: activeSettings.mode,
            provider: activeSettings.provider,
            enableDefenseReconciler: activeSettings.enableDefenseReconciler,
            caseId: opts?.caseId,
            model: activeSettings.modelOverride.trim() || undefined,
          },
          {
            openAiKey: activeSettings.openAiKey.trim() || undefined,
            anthropicKey: activeSettings.anthropicKey.trim() || undefined,
          }
        );

        setReport(nextReport);
        setSelectedFindingId(nextReport.activeFindings[0]?.id ?? null);
        setScrollTrigger((n) => n + 1);
        setSuppressedOpen(false);
        setActiveTab('ALL');

        const activeCount = nextReport.activeFindings.length;
        const suppressedCount = nextReport.suppressedFindings.length;
        toast.success(
          activeCount === 0
            ? `No contradictions found (${suppressedCount} filtered)`
            : `${activeCount} contradiction${activeCount === 1 ? '' : 's'} verified (${suppressedCount} filtered)`
        );
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Analysis failed unexpectedly.';
        setErrorMessage(msg);
        toast.error(msg);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [settings]
  );

  const handleSelectCase = useCallback(
    (caseId: string) => {
      const chosen = cases.find((c) => c.id === caseId);
      if (!chosen) return;
      setIsCustomTranscript(false);
      setActiveCaseId(chosen.id);
      setTranscript1(chosen.transcript1);
      setTranscript2(chosen.transcript2);
      void runAnalysis(chosen.transcript1, chosen.transcript2, { caseId: chosen.id });
    },
    [cases, runAnalysis]
  );

  const handleSubmitCustomTranscripts = useCallback(
    (t1: string, t2: string) => {
      setTranscript1(t1);
      setTranscript2(t2);
      const matchesCurrentCase =
        activeCase &&
        activeCase.transcript1.trim() === t1.trim() &&
        activeCase.transcript2.trim() === t2.trim();
      setIsCustomTranscript(!matchesCurrentCase);
      if (!matchesCurrentCase) setActiveCaseId(null);
      setInputModalOpen(false);
      void runAnalysis(t1, t2, { caseId: matchesCurrentCase ? activeCase?.id : undefined });
    },
    [activeCase, runAnalysis]
  );

  const handleSelectFinding = useCallback((id: string | null) => {
    setSelectedFindingId(id);
    if (id) setScrollTrigger((n) => n + 1);
  }, []);

  const handleTogglePin = useCallback(
    (id: string) => {
      setPinnedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        persistTriage(next, dismissedIds, promotedIds, notes);
        return next;
      });
    },
    [dismissedIds, notes, persistTriage, promotedIds]
  );

  const handleDismissFinding = useCallback(
    (id: string) => {
      const nextDismissed = new Set(dismissedIds);
      nextDismissed.add(id);
      const nextPromoted = new Set(promotedIds);
      nextPromoted.delete(id);
      const nextPinned = new Set(pinnedIds);
      nextPinned.delete(id);
      setDismissedIds(nextDismissed);
      setPromotedIds(nextPromoted);
      setPinnedIds(nextPinned);
      persistTriage(nextPinned, nextDismissed, nextPromoted, notes);
    },
    [dismissedIds, notes, persistTriage, pinnedIds, promotedIds]
  );

  const handleRestoreDismissed = useCallback(
    (id: string) => {
      const nextDismissed = new Set(dismissedIds);
      nextDismissed.delete(id);
      setDismissedIds(nextDismissed);
      persistTriage(pinnedIds, nextDismissed, promotedIds, notes);
    },
    [dismissedIds, notes, persistTriage, pinnedIds, promotedIds]
  );

  const handlePromoteSuppressed = useCallback(
    (id: string) => {
      const nextPromoted = new Set(promotedIds);
      nextPromoted.add(id);
      const nextDismissed = new Set(dismissedIds);
      nextDismissed.delete(id);
      setPromotedIds(nextPromoted);
      setDismissedIds(nextDismissed);
      persistTriage(pinnedIds, nextDismissed, nextPromoted, notes);
      setSelectedFindingId(id);
      setScrollTrigger((n) => n + 1);
    },
    [dismissedIds, notes, persistTriage, pinnedIds, promotedIds]
  );

  const handleNoteChange = useCallback(
    (id: string, noteText: string) => {
      setNotes((prev) => {
        const next = { ...prev, [id]: noteText };
        persistTriage(pinnedIds, dismissedIds, promotedIds, next);
        return next;
      });
    },
    [dismissedIds, persistTriage, pinnedIds, promotedIds]
  );

  const handleSaveSettings = useCallback(
    (nextSettings: SessionSettings) => {
      setSettings(nextSettings);
      toast.success('Engine settings saved');
      void runAnalysis(transcript1, transcript2, {
        caseId: activeCaseId ?? undefined,
        overrideSettings: nextSettings,
      });
    },
    [activeCaseId, runAnalysis, transcript1, transcript2]
  );

  const effectiveActiveFindings = useMemo(() => {
    if (!report) return [];
    const baseActive = report.activeFindings.filter((f) => !dismissedIds.has(f.id));
    const promoted = report.suppressedFindings.filter((f) => promotedIds.has(f.id));
    return [...baseActive, ...promoted];
  }, [report, dismissedIds, promotedIds]);

  const effectiveSuppressedFindings = useMemo(() => {
    if (!report) return [];
    const remainingSuppressed = report.suppressedFindings.filter((f) => !promotedIds.has(f.id));
    const dismissed = report.activeFindings.filter((f) => dismissedIds.has(f.id));
    return [...remainingSuppressed, ...dismissed];
  }, [report, dismissedIds, promotedIds]);

  const selectedFinding = useMemo(() => {
    if (!selectedFindingId) return null;
    return (
      effectiveActiveFindings.find((f) => f.id === selectedFindingId) ??
      effectiveSuppressedFindings.find((f) => f.id === selectedFindingId) ??
      null
    );
  }, [effectiveActiveFindings, effectiveSuppressedFindings, selectedFindingId]);

  const selectedIsSuppressed = useMemo(
    () =>
      selectedFinding
        ? effectiveSuppressedFindings.some((f) => f.id === selectedFinding.id)
        : false,
    [effectiveSuppressedFindings, selectedFinding]
  );

  // Keyboard navigation: j / k step through active contradictions
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (inputModalOpen || auditModalOpen || exportModalOpen || settingsModalOpen) return;

      if (e.key === 'j' || e.key === 'J') {
        if (effectiveActiveFindings.length === 0) return;
        e.preventDefault();
        const idx = effectiveActiveFindings.findIndex((f) => f.id === selectedFindingId);
        const nextIdx = idx < 0 ? 0 : (idx + 1) % effectiveActiveFindings.length;
        handleSelectFinding(effectiveActiveFindings[nextIdx].id);
      } else if (e.key === 'k' || e.key === 'K') {
        if (effectiveActiveFindings.length === 0) return;
        e.preventDefault();
        const idx = effectiveActiveFindings.findIndex((f) => f.id === selectedFindingId);
        const prevIdx = idx <= 0 ? effectiveActiveFindings.length - 1 : idx - 1;
        handleSelectFinding(effectiveActiveFindings[prevIdx].id);
      } else if (e.key === 'Escape') {
        setSelectedFindingId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    auditModalOpen,
    effectiveActiveFindings,
    exportModalOpen,
    handleSelectFinding,
    inputModalOpen,
    selectedFindingId,
    settingsModalOpen,
  ]);

  return (
    <Tooltip.Provider delayDuration={200}>
      <div className="min-h-screen lg:h-screen flex flex-col bg-[#09090B] text-[#F4F4F5] lg:overflow-hidden">
        <TopBar
          cases={cases}
          activeCaseId={activeCaseId}
          isCustomTranscript={isCustomTranscript}
          witnessName={report?.transcript1.metadata.witnessName ?? activeCase?.witnessName ?? null}
          elapsedLabel={report?.audit.elapsedBetweenDepositions ?? null}
          executionMode={report?.audit.executionMode ?? null}
          modelUsed={report?.audit.modelUsed ?? null}
          health={health}
          overrideCount={report?.audit.deterministicOverrideCount ?? 0}
          hasReport={Boolean(report)}
          isAnalyzing={isAnalyzing}
          onSelectCase={handleSelectCase}
          onSelectCustomTranscript={() => setInputModalOpen(true)}
          onOpenTranscriptInput={() => setInputModalOpen(true)}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenAuditLog={() => setAuditModalOpen(true)}
          onOpenExportBrief={() => setExportModalOpen(true)}
          onReAnalyze={() =>
            void runAnalysis(transcript1, transcript2, {
              caseId: activeCaseId ?? undefined,
            })
          }
        />

        {errorMessage && (
          <div className="shrink-0 bg-red-950/60 border-b border-red-900/60 px-4 py-2 flex items-center justify-between gap-3 text-[12.5px] text-red-200">
            <div className="flex items-center gap-2">
              <WarningCircle size={15} className="text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-[12px] text-zinc-200 underline underline-offset-2"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 3-Pane Linear/Harvey Workbench: Queue (268px) | Dual Transcripts (flex-1) | Inspector (368px) */}
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <div className="w-full lg:w-[268px] shrink-0 lg:border-r border-b lg:border-b-0 border-[#1E1E24] min-h-[260px] lg:min-h-0">
            <FindingsQueue
              report={report}
              activeTab={activeTab}
              sortBy={sortBy}
              selectedFindingId={selectedFindingId}
              pinnedIds={pinnedIds}
              dismissedIds={dismissedIds}
              promotedIds={promotedIds}
              suppressedOpen={suppressedOpen}
              onTabChange={setActiveTab}
              onSortChange={setSortBy}
              onSelectFinding={(id) => handleSelectFinding(id)}
              onToggleSuppressedOpen={() => setSuppressedOpen((v) => !v)}
              onRestoreDismissed={handleRestoreDismissed}
              onPromoteSuppressed={handlePromoteSuppressed}
            />
          </div>

          <div className="flex-1 min-w-0 min-h-[480px] lg:min-h-0 lg:border-r border-b lg:border-b-0 border-[#1E1E24]">
            <TranscriptViewer
              transcript1={report?.transcript1 ?? null}
              transcript2={report?.transcript2 ?? null}
              findings={effectiveActiveFindings}
              suppressedFindings={effectiveSuppressedFindings}
              selectedFindingId={selectedFindingId}
              scrollTrigger={scrollTrigger}
              isLoading={isAnalyzing}
              onSelectFinding={handleSelectFinding}
            />
          </div>

          <div className="w-full lg:w-[368px] shrink-0 min-h-[420px] lg:min-h-0">
            <FindingInspector
              finding={selectedFinding}
              isSuppressedItem={selectedIsSuppressed}
              isPinned={selectedFinding ? pinnedIds.has(selectedFinding.id) : false}
              note={selectedFinding ? notes[selectedFinding.id] ?? '' : ''}
              totalActiveCount={effectiveActiveFindings.length}
              suppressedCount={effectiveSuppressedFindings.length}
              onTogglePin={handleTogglePin}
              onDismiss={handleDismissFinding}
              onPromoteSuppressed={handlePromoteSuppressed}
              onNoteChange={handleNoteChange}
            />
          </div>
        </main>

        {/* Modals */}
        <TranscriptInputModal
          open={inputModalOpen}
          onOpenChange={setInputModalOpen}
          initialTranscript1={transcript1}
          initialTranscript2={transcript2}
          isAnalyzing={isAnalyzing}
          onSubmit={handleSubmitCustomTranscripts}
        />

        <PipelineAuditModal
          open={auditModalOpen}
          onOpenChange={setAuditModalOpen}
          report={report}
          onJumpToFinding={(id) => {
            setAuditModalOpen(false);
            handleSelectFinding(id);
          }}
        />

        <ExportBriefModal
          open={exportModalOpen}
          onOpenChange={setExportModalOpen}
          report={report}
          caseTitle={
            activeCase
              ? `${activeCase.title} (${activeCase.caseNumber})`
              : report?.transcript1.metadata.witnessName
                ? `Deposition Review: ${report.transcript1.metadata.witnessName}`
                : 'Custom Deposition Impeachment Brief'
          }
          pinnedIds={pinnedIds}
          dismissedIds={dismissedIds}
          promotedIds={promotedIds}
          notes={notes}
        />

        <SettingsModal
          open={settingsModalOpen}
          onOpenChange={setSettingsModalOpen}
          health={health}
          settings={settings}
          onSave={handleSaveSettings}
        />
      </div>
    </Tooltip.Provider>
  );
}
