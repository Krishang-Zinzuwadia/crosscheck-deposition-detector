'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { CaseSummaryBar, type SummaryFilterMode } from '@/components/CaseSummaryBar';
import { TranscriptViewer } from '@/components/TranscriptViewer';
import {
  FindingsPanel,
  type FindingsSort,
  type FindingsTab,
} from '@/components/FindingsPanel';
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
    if (!raw) {
      return { pinnedIds: [], dismissedIds: [], promotedIds: [], notes: {} };
    }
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
    // Ignore quota errors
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
  const [analysisStage, setAnalysisStage] = useState<1 | 2 | 3>(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<FindingsTab>('ALL');
  const [sortBy, setSortBy] = useState<FindingsSort>('CONFIDENCE');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    initialReport.activeFindings[0]?.id ?? null
  );
  const [scrollTrigger, setScrollTrigger] = useState(0);
  const [suppressedOpen, setSuppressedOpen] = useState(false);

  // Per-case attorney triage state
  const triageKey = isCustomTranscript ? 'custom' : activeCaseId ?? 'default';
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [promotedIds, setPromotedIds] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});

  // Session settings (API keys stay strictly in React memory, never written to storage)
  const [settings, setSettings] = useState<SessionSettings>(DEFAULT_SETTINGS);

  // Modals
  const [inputModalOpen, setInputModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const suppressedSectionRef = useRef<HTMLDivElement | null>(null);

  const activeCase = useMemo(
    () => (isCustomTranscript ? null : cases.find((c) => c.id === activeCaseId) ?? null),
    [cases, activeCaseId, isCustomTranscript]
  );

  // Refresh server health on mount
  useEffect(() => {
    fetchHealth()
      .then((h) => setHealth(h))
      .catch(() => {
        // Keep SSR initialHealth on transient error
      });
  }, []);

  // Load persisted attorney triage whenever case changes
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
      opts?: { caseId?: string; overrideSettings?: SessionSettings; silentToast?: boolean }
    ) => {
      const activeSettings = opts?.overrideSettings ?? settings;
      setIsAnalyzing(true);
      setErrorMessage(null);
      setAnalysisStage(1);

      const stage2Timer = window.setTimeout(() => setAnalysisStage(2), 180);
      const stage3Timer = window.setTimeout(() => setAnalysisStage(3), 460);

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

        if (!opts?.silentToast) {
          const activeCount = nextReport.activeFindings.length;
          const suppressedCount = nextReport.suppressedFindings.length;
          toast.success(
            activeCount === 0
              ? `Verified clean testimony (${suppressedCount} minor variance${suppressedCount === 1 ? '' : 's'} suppressed)`
              : `Found ${activeCount} impeachable contradiction${activeCount === 1 ? '' : 's'} (${suppressedCount} false positive${suppressedCount === 1 ? '' : 's'} quarantined)`
          );
        }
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
        window.clearTimeout(stage2Timer);
        window.clearTimeout(stage3Timer);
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
      setSearchQuery('');
      void runAnalysis(chosen.transcript1, chosen.transcript2, { caseId: chosen.id });
    },
    [cases, runAnalysis]
  );

  const handleSelectCustomTranscript = useCallback(() => {
    setInputModalOpen(true);
  }, []);

  const handleSubmitCustomTranscripts = useCallback(
    (t1: string, t2: string) => {
      setTranscript1(t1);
      setTranscript2(t2);
      const matchesCurrentCase =
        activeCase &&
        activeCase.transcript1.trim() === t1.trim() &&
        activeCase.transcript2.trim() === t2.trim();
      setIsCustomTranscript(!matchesCurrentCase);
      if (!matchesCurrentCase) {
        setActiveCaseId(null);
      }
      setInputModalOpen(false);
      void runAnalysis(t1, t2, { caseId: matchesCurrentCase ? activeCase?.id : undefined });
    },
    [activeCase, runAnalysis]
  );

  const handleSelectFinding = useCallback((id: string | null) => {
    setSelectedFindingId(id);
    if (id) {
      setScrollTrigger((n) => n + 1);
    }
  }, []);

  const handleTogglePin = useCallback(
    (id: string) => {
      setPinnedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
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

  const handleSummaryFilterChange = useCallback((filter: SummaryFilterMode) => {
    setActiveTab(filter);
  }, []);

  const handleJumpToSuppressed = useCallback(() => {
    setSuppressedOpen(true);
    window.setTimeout(() => {
      suppressedSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  }, []);

  const handleSaveSettings = useCallback(
    (nextSettings: SessionSettings) => {
      setSettings(nextSettings);
      toast.success('Engine settings saved for this session');
      void runAnalysis(transcript1, transcript2, {
        caseId: activeCaseId ?? undefined,
        overrideSettings: nextSettings,
      });
    },
    [activeCaseId, runAnalysis, transcript1, transcript2]
  );

  // Effective visible active findings (respecting attorney dismiss/promote) for transcript highlights & keyboard navigation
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

  // Keyboard shortcuts: j / k to step through active findings, Escape to clear selection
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
      if (inputModalOpen || auditModalOpen || exportModalOpen || settingsModalOpen) {
        return;
      }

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
        const prevIdx =
          idx <= 0 ? effectiveActiveFindings.length - 1 : idx - 1;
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

  const summaryFilterMode: SummaryFilterMode =
    activeTab === 'DIRECT' || activeTab === 'INFERENTIAL' ? activeTab : 'ALL';

  return (
    <Tooltip.Provider delayDuration={200}>
      <div className="min-h-screen flex flex-col bg-[#07090D] text-[#EDE9DF] obsidian-ambient">
        <TopBar
          cases={cases}
          activeCaseId={activeCaseId}
          isCustomTranscript={isCustomTranscript}
          executionMode={report?.audit.executionMode ?? null}
          modelUsed={report?.audit.modelUsed ?? null}
          health={health}
          overrideCount={report?.audit.deterministicOverrideCount ?? 0}
          hasReport={Boolean(report)}
          isAnalyzing={isAnalyzing}
          onSelectCase={handleSelectCase}
          onSelectCustomTranscript={handleSelectCustomTranscript}
          onOpenTranscriptInput={() => setInputModalOpen(true)}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenAuditLog={() => setAuditModalOpen(true)}
          onOpenExportBrief={() => setExportModalOpen(true)}
        />

        <CaseSummaryBar
          report={report}
          activeCase={activeCase}
          activeFilter={summaryFilterMode}
          isAnalyzing={isAnalyzing}
          analysisStage={analysisStage}
          onFilterChange={handleSummaryFilterChange}
          onJumpToSuppressed={handleJumpToSuppressed}
          onReAnalyze={() =>
            void runAnalysis(transcript1, transcript2, {
              caseId: activeCaseId ?? undefined,
            })
          }
          onInspectConfidence={() => setAuditModalOpen(true)}
        />

        {errorMessage && (
          <div className="mx-auto w-full max-w-[1680px] px-4 sm:px-6 pt-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
              <div className="flex items-center gap-2.5">
                <WarningCircle size={18} weight="duotone" className="text-red-400 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-xs font-medium text-red-300 hover:text-red-100 underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Main Dual-Pane Workbench: Synchronized Transcripts (55%) | Actionable Findings (45%) */}
        <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 sm:px-6 py-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <section className="xl:col-span-7 xl:sticky xl:top-[72px] xl:h-[calc(100vh-92px)] flex flex-col min-h-[560px]">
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
            </section>

            <section className="xl:col-span-5 flex flex-col min-w-0">
              <FindingsPanel
                report={report}
                activeTab={activeTab}
                sortBy={sortBy}
                searchQuery={searchQuery}
                selectedFindingId={selectedFindingId}
                pinnedIds={pinnedIds}
                dismissedIds={dismissedIds}
                promotedIds={promotedIds}
                notes={notes}
                suppressedOpen={suppressedOpen}
                suppressedSectionRef={suppressedSectionRef}
                onTabChange={setActiveTab}
                onSortChange={setSortBy}
                onSearchChange={setSearchQuery}
                onSelectFinding={handleSelectFinding}
                onTogglePin={handleTogglePin}
                onDismissFinding={handleDismissFinding}
                onRestoreDismissed={handleRestoreDismissed}
                onPromoteSuppressed={handlePromoteSuppressed}
                onNoteChange={handleNoteChange}
                onToggleSuppressedOpen={() => setSuppressedOpen((prev) => !prev)}
              />
            </section>
          </div>
        </main>

        {/* Radix Obsidian Modals */}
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
