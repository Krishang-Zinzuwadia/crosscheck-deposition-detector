'use client';

import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle,
  Cpu,
  FunnelSimple,
  Lightning,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  WarningOctagon,
  X,
} from '@phosphor-icons/react';
import type {
  AnalysisReport,
  AnalyzedFinding,
  ConfidenceFactor,
  ContradictionType,
  ExecutionMode,
} from '@/engine/types';
import { cn } from '@/lib/cn';

export interface PipelineAuditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: AnalysisReport | null;
  onJumpToFinding?: (findingId: string) => void;
}

type AuditFilter = 'ALL' | 'OVERRIDES' | 'ACTIVE' | 'SUPPRESSED';

const FACTOR_COLUMNS: Array<{
  key: ConfidenceFactor['key'];
  short: string;
  label: string;
  weight: number;
}> = [
  { key: 'grounding', short: 'G', label: 'Verbatim Quote Grounding', weight: 20 },
  { key: 'commitment', short: 'C', label: 'Epistemic Commitment', weight: 22 },
  { key: 'opposition', short: 'O', label: 'Logical & Semantic Opposition', weight: 25 },
  { key: 'scope', short: 'S', label: 'Entity & Scope Alignment', weight: 15 },
  { key: 'directness', short: 'D', label: 'Inferential Directness', weight: 10 },
  { key: 'precision', short: 'P', label: 'Temporal / Quant Precision', weight: 8 },
];

const GUARDRAIL_LEGEND = [
  { id: 'FP_CAP', detail: 'Suppressed FP scaled to 5–25%' },
  { id: 'UNGROUNDED_CAP', detail: 'Grounding < 60% capped at 35%' },
  { id: 'INFERENTIAL_CEILING', detail: 'Inferential capped at 88%' },
  { id: 'DEFENSE_DAMPENER', detail: 'Reconcilable inferential -6 pts' },
  { id: 'GLOBAL_BOUNDS', detail: 'Strict integer [5–98%], never 100%' },
] as const;

function formatExecutionMode(mode: ExecutionMode): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (mode) {
    case 'live_openai':
      return {
        label: 'OpenAI Live',
        dotClass: 'bg-[#34D399]',
        textClass: 'text-[#6EE7B7]',
      };
    case 'live_claude':
      return {
        label: 'Claude Live',
        dotClass: 'bg-[#FBBF24]',
        textClass: 'text-[#FCD34D]',
      };
    case 'deterministic_replay':
      return {
        label: 'Deterministic Replay',
        dotClass: 'bg-[#C9A45A]',
        textClass: 'text-[#D8B56D]',
      };
    case 'local_heuristic':
      return {
        label: 'Local Heuristic',
        dotClass: 'bg-[#94A3B8]',
        textClass: 'text-[#CBD5E1]',
      };
  }
}

function TypeBadge({ type }: { type: ContradictionType }) {
  if (type === 'DIRECT') {
    return (
      <span className="inline-flex items-center rounded border border-[#EF4444]/35 bg-[#EF4444]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FCA5A5]">
        DIRECT
      </span>
    );
  }
  if (type === 'INFERENTIAL') {
    return (
      <span className="inline-flex items-center rounded border border-[#F59E0B]/35 bg-[#F59E0B]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FCD34D]">
        INFERENTIAL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-[#94A3B8]/30 bg-[#94A3B8]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
      FALSE POS
    </span>
  );
}

function getFactorMap(finding: AnalyzedFinding): Record<ConfidenceFactor['key'], ConfidenceFactor | undefined> {
  const map: Record<ConfidenceFactor['key'], ConfidenceFactor | undefined> = {
    grounding: undefined,
    commitment: undefined,
    opposition: undefined,
    scope: undefined,
    directness: undefined,
    precision: undefined,
  };
  for (const factor of finding.confidence.factors) {
    map[factor.key] = factor;
  }
  return map;
}

function rawScoreToneClass(rawScore: number): string {
  if (rawScore >= 0.85) {
    return 'text-[#6EE7B7]';
  }
  if (rawScore >= 0.6) {
    return 'text-[#F2EFE9]';
  }
  if (rawScore >= 0.35) {
    return 'text-[#FCD34D]';
  }
  return 'text-[#F87171]';
}

export function PipelineAuditModal({
  open,
  onOpenChange,
  report,
  onJumpToFinding,
}: PipelineAuditModalProps) {
  const [filter, setFilter] = useState<AuditFilter>('ALL');

  const findings = report?.allFindings ?? [];

  const counts = useMemo(() => {
    const overrides = findings.filter((item) => item.overridden).length;
    const active = findings.filter((item) => item.finalType !== 'FALSE_POSITIVE').length;
    const suppressed = findings.filter((item) => item.finalType === 'FALSE_POSITIVE').length;
    return { all: findings.length, overrides, active, suppressed };
  }, [findings]);

  const filteredFindings = useMemo(() => {
    switch (filter) {
      case 'OVERRIDES':
        return findings.filter((item) => item.overridden);
      case 'ACTIVE':
        return findings.filter((item) => item.finalType !== 'FALSE_POSITIVE');
      case 'SUPPRESSED':
        return findings.filter((item) => item.finalType === 'FALSE_POSITIVE');
      default:
        return findings;
    }
  }, [findings, filter]);

  const handleRowClick = (findingId: string) => {
    if (!onJumpToFinding) {
      return;
    }
    onJumpToFinding(findingId);
    onOpenChange(false);
  };

  const audit = report?.audit ?? null;
  const modeMeta = audit ? formatExecutionMode(audit.executionMode) : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[96vw] max-w-[1320px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#12100E] text-[#F2EFE9] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] focus:outline-none">
          {/* Champagne top specular accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#C9A45A]/50 to-transparent"
          />

          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#C9A45A]">
                  <ShieldCheck size={13} weight="duotone" />
                  <span>Neuro-Symbolic Verification Ledger</span>
                </span>
                <span className="rounded border border-[#C9A45A]/25 bg-[#C9A45A]/[0.08] px-1.5 py-0.5 font-mono text-[9.5px] text-[#D8B56D]">
                  0% LLM Score Pass-Through
                </span>
              </div>
              <Dialog.Title className="mt-1 font-serif text-[21px] font-medium tracking-[-0.015em] text-[#F2EFE9]">
                Pipeline Audit &amp; Deterministic Override Inspector
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-[#9BA4B5]">
                Side-by-side comparison of every Stage 2 neural hypothesis against its Stage 3
                symbolic verdict, adjudication rule, 6 deterministic sub-scores, and confidence
                guardrails.
              </Dialog.Description>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close pipeline audit inspector"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
              >
                <X size={15} weight="bold" />
              </button>
            </Dialog.Close>
          </div>

          {!report || !audit || !modeMeta ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <WarningOctagon size={36} weight="duotone" className="text-[#667085]" />
              <p className="mt-3 font-serif text-[18px] text-[#F2EFE9]">
                No Verification Report Available
              </p>
              <p className="mt-1 max-w-md text-[13px] text-[#9BA4B5]">
                Run a deposition analysis first to inspect Stage 2 LLM hypotheses, Stage 3 symbolic
                overrides, and per-factor mathematical sub-scores.
              </p>
            </div>
          ) : (
            <>
              {/* Top Audit Summary Strip */}
              <div className="border-b border-white/[0.07] bg-[#0A0E16] px-5 py-3.5 sm:px-6">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {/* Execution Mode */}
                  <div className="rounded-xl border border-white/[0.07] bg-[#101522] px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#667085]">
                      Execution Mode
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className={cn('h-2 w-2 rounded-full', modeMeta.dotClass)} />
                      <span className={cn('truncate text-[13px] font-medium', modeMeta.textClass)}>
                        {modeMeta.label}
                      </span>
                    </div>
                  </div>

                  {/* Model Used */}
                  <div className="rounded-xl border border-white/[0.07] bg-[#101522] px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#667085]">
                      Model Used
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Cpu size={13} weight="duotone" className="shrink-0 text-[#9BA4B5]" />
                      <span
                        title={audit.modelUsed ?? 'Deterministic Engine'}
                        className="truncate font-mono text-[12px] text-[#F2EFE9]"
                      >
                        {audit.modelUsed ?? 'Symbolic / Fixture'}
                      </span>
                    </div>
                  </div>

                  {/* Defense Reconciler */}
                  <div className="rounded-xl border border-white/[0.07] bg-[#101522] px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#667085]">
                      Defense Reconciler
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {audit.defenseReconcilerUsed ? (
                        <>
                          <CheckCircle size={14} weight="duotone" className="text-[#34D399]" />
                          <span className="text-[13px] font-medium text-[#6EE7B7]">Active</span>
                        </>
                      ) : (
                        <>
                          <FunnelSimple size={14} weight="duotone" className="text-[#667085]" />
                          <span className="text-[13px] font-medium text-[#9BA4B5]">Bypassed</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Total Candidates */}
                  <div className="rounded-xl border border-white/[0.07] bg-[#101522] px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#667085]">
                      Total Candidates
                    </p>
                    <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                      <span className="font-mono text-[20px] font-semibold leading-none text-[#F2EFE9]">
                        {audit.totalCandidatesExtracted}
                      </span>
                      <span className="font-mono text-[10.5px] text-[#7D879B]">
                        {audit.activeCount} act · {audit.suppressedCount} sup
                      </span>
                    </div>
                  </div>

                  {/* Deterministic Overrides Caught (Champagne Highlight!) */}
                  <div
                    className={cn(
                      'rounded-xl border px-3 py-2.5 transition-colors',
                      audit.deterministicOverrideCount > 0
                        ? 'border-[#C9A45A]/50 bg-[#C9A45A]/[0.11] shadow-[0_0_24px_-10px_rgba(214,178,110,0.45),inset_0_1px_0_rgba(214,178,110,0.25)]'
                        : 'border-white/[0.07] bg-[#101522]',
                    )}
                  >
                    <p
                      className={cn(
                        'font-mono text-[9.5px] uppercase tracking-[0.14em]',
                        audit.deterministicOverrideCount > 0
                          ? 'text-[#D8B56D]'
                          : 'text-[#667085]',
                      )}
                    >
                      Overrides Caught
                    </p>
                    <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                      <span
                        className={cn(
                          'font-mono text-[20px] font-semibold leading-none',
                          audit.deterministicOverrideCount > 0
                            ? 'text-[#F3D79B]'
                            : 'text-[#9BA4B5]',
                        )}
                      >
                        {audit.deterministicOverrideCount}
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] text-[#C9A45A]">
                        <Sparkle size={11} weight="duotone" />
                        <span>symbolic</span>
                      </span>
                    </div>
                  </div>

                  {/* Pipeline Duration */}
                  <div className="rounded-xl border border-white/[0.07] bg-[#101522] px-3 py-2.5">
                    <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#667085]">
                      Pipeline Duration
                    </p>
                    <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                      <span className="font-mono text-[20px] font-semibold leading-none text-[#F2EFE9]">
                        {audit.durationMs < 1000
                          ? `${audit.durationMs}`
                          : (audit.durationMs / 1000).toFixed(2)}
                      </span>
                      <span className="font-mono text-[11px] text-[#7D879B]">
                        {audit.durationMs < 1000 ? 'ms' : 'sec'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Filter Bar */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'ALL', label: `All Candidates (${counts.all})` },
                        { id: 'OVERRIDES', label: `Overrides Caught (${counts.overrides})` },
                        { id: 'ACTIVE', label: `Active (${counts.active})` },
                        { id: 'SUPPRESSED', label: `Suppressed (${counts.suppressed})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors',
                          filter === tab.id
                            ? tab.id === 'OVERRIDES'
                              ? 'border-[#C9A45A]/55 bg-[#C9A45A]/15 text-[#F3D79B]'
                              : 'border-white/[0.2] bg-[#182032] text-[#F2EFE9]'
                            : 'border-white/[0.07] bg-white/[0.02] text-[#8B95A9] hover:border-white/[0.14] hover:text-[#CBD5E1]',
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {onJumpToFinding && (
                    <span className="font-mono text-[10.5px] text-[#667085]">
                      Click any candidate row to jump directly to its finding card
                    </span>
                  )}
                </div>
              </div>

              {/* Interactive Audit Matrix Table */}
              <div className="min-h-0 flex-1 overflow-auto obsidian-scroll">
                {filteredFindings.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <p className="font-serif text-[16px] text-[#F2EFE9]">
                      No candidates match this filter
                    </p>
                    <p className="mt-1 text-[12.5px] text-[#7D879B]">
                      Switch back to &ldquo;All Candidates&rdquo; to inspect the full extraction
                      matrix.
                    </p>
                  </div>
                ) : (
                  <table className="w-full min-w-[980px] border-collapse text-left">
                    <thead className="sticky top-0 z-10 border-b border-white/[0.08] bg-[#0B0F18]/95 backdrop-blur-md">
                      <tr className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#7D879B]">
                        <th className="px-4 py-2.5 font-medium">Topic &amp; Citations</th>
                        <th className="px-3 py-2.5 font-medium">Stage 2 LLM</th>
                        <th className="px-3 py-2.5 font-medium">Stage 3 Symbolic</th>
                        <th className="px-3 py-2.5 font-medium">Rule ID</th>
                        {FACTOR_COLUMNS.map((col) => (
                          <th
                            key={col.key}
                            title={`${col.label} (weight ${col.weight} pts)`}
                            className="px-2 py-2.5 text-center font-medium"
                          >
                            <span className="text-[#CBD5E1]">{col.short}</span>
                            <span className="block text-[9px] text-[#667085]">{col.weight}pt</span>
                          </th>
                        ))}
                        <th className="px-3 py-2.5 text-right font-medium">Base → Final</th>
                        {onJumpToFinding && <th className="w-10 px-3 py-2.5" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-[12.5px]">
                      {filteredFindings.map((finding) => {
                        const factorMap = getFactorMap(finding);
                        const guardrails = finding.confidence.guardrailsApplied;
                        return (
                          <tr
                            key={finding.id}
                            onClick={() => handleRowClick(finding.id)}
                            className={cn(
                              'group transition-colors',
                              onJumpToFinding && 'cursor-pointer',
                              finding.overridden
                                ? 'bg-[#C9A45A]/[0.045] hover:bg-[#C9A45A]/[0.095]'
                                : 'hover:bg-[#131927]',
                            )}
                          >
                            {/* Topic */}
                            <td className="max-w-[260px] px-4 py-3 align-top">
                              <p className="font-medium leading-snug text-[#F2EFE9] group-hover:text-[#F8E7C1]">
                                {finding.topic}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#7D879B]">
                                <span>{finding.t1Grounding.citation}</span>
                                <span className="text-[#3C465C]">vs</span>
                                <span>{finding.t2Grounding.citation}</span>
                              </div>
                            </td>

                            {/* Stage 2 LLM Hypothesis */}
                            <td className="px-3 py-3 align-top">
                              <TypeBadge type={finding.llmCandidateType} />
                              <p className="mt-1 font-mono text-[9.5px] text-[#667085]">
                                {finding.contradictionMechanism.replace(/_/g, ' ')}
                              </p>
                            </td>

                            {/* Stage 3 Symbolic Verdict + Glowing OVERRIDDEN Pill */}
                            <td className="max-w-[210px] px-3 py-3 align-top">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <TypeBadge type={finding.finalType} />
                                {finding.overridden && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#C9A45A]/60 bg-[#C9A45A]/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#F5DC9F] shadow-[0_0_16px_-2px_rgba(214,178,110,0.65)]">
                                    <Lightning size={10} weight="fill" />
                                    <span>OVERRIDDEN</span>
                                  </span>
                                )}
                              </div>
                              <p
                                title={finding.classification.reason}
                                className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#8B95A9]"
                              >
                                {finding.classification.reason}
                              </p>
                            </td>

                            {/* Rule ID */}
                            <td className="px-3 py-3 align-top">
                              <span
                                className={cn(
                                  'inline-block rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-medium',
                                  finding.overridden
                                    ? 'border-[#C9A45A]/35 bg-[#C9A45A]/10 text-[#D8B56D]'
                                    : 'border-white/[0.08] bg-white/[0.03] text-[#CBD5E1]',
                                )}
                              >
                                {finding.classification.ruleId}
                              </span>
                            </td>

                            {/* 6 Deterministic Sub-Scores */}
                            {FACTOR_COLUMNS.map((col) => {
                              const f = factorMap[col.key];
                              const raw = f?.rawScore ?? 0;
                              const pts = f?.weightedPoints ?? 0;
                              return (
                                <td
                                  key={col.key}
                                  title={
                                    f
                                      ? `${f.label}: raw ${raw.toFixed(2)} (${pts}/${f.weight} pts) — ${f.explanation}`
                                      : col.label
                                  }
                                  className="px-2 py-3 text-center align-top font-mono tabular-nums"
                                >
                                  <span
                                    className={cn(
                                      'text-[12px] font-semibold',
                                      rawScoreToneClass(raw),
                                    )}
                                  >
                                    {raw.toFixed(2)}
                                  </span>
                                  <span className="mt-0.5 block text-[9.5px] text-[#667085]">
                                    {pts.toFixed(1)}p
                                  </span>
                                </td>
                              );
                            })}

                            {/* Base -> Final Confidence */}
                            <td className="px-3 py-3 text-right align-top font-mono tabular-nums">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span className="text-[11.5px] text-[#7D879B]">
                                  {finding.confidence.baseScore.toFixed(1)}
                                </span>
                                <ArrowRight size={11} weight="bold" className="text-[#4B556B]" />
                                <span
                                  className={cn(
                                    'text-[14px] font-semibold',
                                    finding.finalType === 'FALSE_POSITIVE'
                                      ? 'text-[#94A3B8]'
                                      : finding.confidence.finalScore >= 80
                                        ? 'text-[#C9A45A]'
                                        : 'text-[#F2EFE9]',
                                  )}
                                >
                                  {finding.confidence.finalScore}%
                                </span>
                              </div>
                              {guardrails.length > 0 && (
                                <div className="mt-1 flex flex-wrap justify-end gap-1">
                                  {guardrails.map((g) => (
                                    <span
                                      key={g.id}
                                      title={`${g.label}: ${g.beforeScore} -> ${g.afterScore} (${g.reason})`}
                                      className="rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1 py-0.5 text-[9px] text-[#FCD34D]"
                                    >
                                      {g.id}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>

                            {/* Row Jump Icon */}
                            {onJumpToFinding && (
                              <td className="px-3 py-3 text-right align-top">
                                <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-[#667085] transition-colors group-hover:border-[#C9A45A]/35 group-hover:bg-[#C9A45A]/10 group-hover:text-[#D8B56D]">
                                  <ArrowUpRight size={14} weight="bold" />
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Concise 6-Factor Formula Legend Footer */}
              <div className="border-t border-white/[0.08] bg-[#090C13] px-5 py-3.5 sm:px-6">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10.5px]">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#C9A45A]">
                      <SlidersHorizontal size={13} weight="duotone" />
                      <span>6-Factor Formula:</span>
                    </span>
                    <span className="text-[#CBD5E1]">
                      G(20) + C(22) + O(25) + S(15) + D(10) + P(8) ={' '}
                      <strong className="text-[#F2EFE9]">100 pts</strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {GUARDRAIL_LEGEND.map((item) => (
                      <span
                        key={item.id}
                        title={item.detail}
                        className="inline-flex items-center gap-1 rounded border border-white/[0.07] bg-white/[0.025] px-2 py-0.5 font-mono text-[9.5px] text-[#9BA4B5]"
                      >
                        <span className="text-[#C9A45A]">{item.id}</span>
                        <span className="hidden text-[#667085] xl:inline">· {item.detail}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
