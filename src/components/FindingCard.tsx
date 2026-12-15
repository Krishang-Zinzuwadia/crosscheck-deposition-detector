'use client';

import { useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowRight,
  BookmarkSimple,
  CaretDown,
  ChatTeardropText,
  Check,
  Copy,
  EyeSlash,
  FunnelSimple,
  Gavel,
  GitBranch,
  Lightning,
  LinkSimple,
  NotePencil,
  Scales,
  ShieldCheck,
  ShieldWarning,
  SlidersHorizontal,
  Sparkle,
  WarningOctagon,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import type {
  AnalyzedFinding,
  ContradictionMechanism,
  HedgingCategory,
  HedgingMarker,
  ImpeachmentStrength,
  ReconciliationBasis,
} from '@/engine/types';
import { cn } from '@/lib/cn';
import { ConfidenceBreakdown } from './ConfidenceBreakdown';

export interface FindingCardProps {
  finding: AnalyzedFinding;
  rank: number;
  isSelected: boolean;
  isPinned: boolean;
  note: string;
  onSelect: () => void;
  onTogglePin: () => void;
  onDismissToSuppressed: () => void;
  onNoteChange: (note: string) => void;
}

type DrawerTab = 'score' | 'logic' | 'rebuttal' | 'notes';

const MECHANISM_LABELS: Record<ContradictionMechanism, string> = {
  EXPLICIT_NEGATION: 'Explicit Negation',
  MUTUALLY_EXCLUSIVE_STATE: 'Mutually Exclusive State',
  TEMPORAL_CONFLICT: 'Temporal Conflict',
  QUANTITATIVE_CONFLICT: 'Quantitative Conflict',
  KNOWLEDGE_REVERSAL: 'Knowledge Reversal',
  IMPLICIT_INFERENCE: 'Implicit Inference',
  SCOPE_SHIFT_EQUIVOCATION: 'Scope Shift / Equivocation',
  OMISSION_CONTRADICTION: 'Omission Contradiction',
  APPROXIMATE_VARIANCE: 'Approximate Variance',
  NON_EXCLUSIVE_ADDITION: 'Non-Exclusive Addition',
  CONSISTENT_REPHRASING: 'Consistent Rephrasing',
  MEMORY_UNCERTAINTY_ONLY: 'Memory Uncertainty Only',
};

const HEDGING_CATEGORY_META: Record<
  HedgingCategory,
  { label: string; description: string; isAbsolutist: boolean }
> = {
  ABSOLUTIST: {
    label: 'Absolutist Commitment',
    description: 'High-certainty phrasing that locks the witness in for FRE 613(b) impeachment.',
    isAbsolutist: true,
  },
  WEAK_MODAL: {
    label: 'Weak Modal Hedge',
    description: 'Modal qualifier softening factual certainty and weakening literal contradiction.',
    isAbsolutist: false,
  },
  COGNITIVE_HEDGE: {
    label: 'Cognitive Hedge',
    description: 'Subjective belief phrasing that allows counsel to argue honest mistake.',
    isAbsolutist: false,
  },
  APPROXIMATOR: {
    label: 'Approximator',
    description: 'Estimate marker widening deterministic numerical or temporal tolerance.',
    isAbsolutist: false,
  },
  MEMORY_DISCLAIMER: {
    label: 'Memory Disclaimer',
    description: 'Explicit recall caveat dampening witness commitment under cross-examination.',
    isAbsolutist: false,
  },
};

const RECONCILIATION_BASIS_LABELS: Record<ReconciliationBasis, string> = {
  IMPRECISE_APPROXIMATION: 'Imprecise Approximation',
  NON_EXCLUSIVE_COMPATIBLE: 'Non-Exclusive / Compatible',
  QUESTION_SCOPE_SHIFT: 'Question Scope Shift',
  MEMORY_FADE_ONLY: 'Memory Fade Only',
  GENUINELY_IRRECONCILABLE: 'Genuinely Irreconcilable',
};

function renderMarkedQuote(quoteText: string, markers: HedgingMarker[]): ReactNode {
  if (!quoteText) {
    return <span className="italic text-[#667085]">No quote text available.</span>;
  }

  const validMarkers = markers
    .filter(
      (m) =>
        Number.isFinite(m.start) &&
        Number.isFinite(m.end) &&
        m.start >= 0 &&
        m.end <= quoteText.length &&
        m.end > m.start,
    )
    .sort((a, b) => a.start - b.start);

  if (validMarkers.length === 0) {
    return quoteText;
  }

  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < validMarkers.length; i += 1) {
    const marker = validMarkers[i];
    if (marker.start < cursor) {
      continue;
    }
    if (marker.start > cursor) {
      nodes.push(
        <span key={`plain-${cursor}`}>{quoteText.slice(cursor, marker.start)}</span>,
      );
    }

    const spanText = quoteText.slice(marker.start, marker.end);
    const meta = HEDGING_CATEGORY_META[marker.category];
    const impactPct = `${marker.impact >= 0 ? '+' : ''}${Math.round(marker.impact * 100)}% commitment`;

    nodes.push(
      <Tooltip.Root key={`marker-${marker.start}-${marker.end}-${i}`}>
        <Tooltip.Trigger asChild>
          <span
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'cursor-help rounded-[3px] px-0.5 transition-colors',
              meta.isAbsolutist
                ? 'bg-[#D6B26E]/[0.13] text-[#F8E7C1] underline decoration-[#D6B26E] decoration-[1.5px] underline-offset-[3px] hover:bg-[#D6B26E]/[0.22]'
                : 'bg-[#F59E0B]/[0.12] text-[#FDE68A] underline decoration-[#F59E0B] decoration-dashed decoration-[1.5px] underline-offset-[3px] hover:bg-[#F59E0B]/[0.22]',
            )}
          >
            {spanText}
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="top"
            sideOffset={6}
            className="z-50 max-w-[260px] rounded-lg border border-[#222A3C] bg-[#0D111A]/95 px-2.5 py-2 text-[11px] leading-relaxed text-[#CBD5E1] shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  'font-mono text-[10px] font-semibold uppercase tracking-[0.08em]',
                  meta.isAbsolutist ? 'text-[#E5C585]' : 'text-[#FCD34D]',
                )}
              >
                {meta.label}
              </span>
              <span className="font-mono text-[10px] text-[#9BA4B5] tabular-nums">
                {impactPct}
              </span>
            </div>
            <p className="mt-1 text-[#9BA4B5]">{meta.description}</p>
            <Tooltip.Arrow className="fill-[#222A3C]" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>,
    );

    cursor = marker.end;
  }

  if (cursor < quoteText.length) {
    nodes.push(<span key={`tail-${cursor}`}>{quoteText.slice(cursor)}</span>);
  }

  return nodes;
}

function getStrengthPillClasses(strength: ImpeachmentStrength): string {
  switch (strength) {
    case 'HIGH':
      return 'border-[#34D399]/30 bg-[#10B981]/[0.10] text-[#6EE7B7]';
    case 'MEDIUM':
      return 'border-[#F59E0B]/30 bg-[#F59E0B]/[0.10] text-[#FCD34D]';
    case 'LOW':
      return 'border-[#94A3B8]/25 bg-[#94A3B8]/[0.09] text-[#94A3B8]';
  }
}

function formatFre613ScriptForCopy(finding: AnalyzedFinding): string {
  const lines = [
    `FRE 613(b) CROSS-EXAMINATION SCRIPT — ${finding.topic}`,
    `Classification: ${finding.finalType} (${finding.confidence.finalScore}% deterministic confidence · ${finding.confidence.impeachmentStrength} impeachment strength)`,
    `Deposition 1 (${finding.t1Grounding.citation}): "${finding.t1Grounding.verifiedQuote || finding.t1Grounding.requestedQuote}"`,
    `Deposition 2 (${finding.t2Grounding.citation}): "${finding.t2Grounding.verifiedQuote || finding.t2Grounding.requestedQuote}"`,
    '',
    `1. COMMIT: ${finding.impeachmentScript.commit}`,
    `2. CREDIT: ${finding.impeachmentScript.credit}`,
    `3. CONFRONT: ${finding.impeachmentScript.confront}`,
  ];
  return lines.join('\n');
}

export function FindingCard({
  finding,
  rank,
  isSelected,
  isPinned,
  note,
  onSelect,
  onTogglePin,
  onDismissToSuppressed,
  onNoteChange,
}: FindingCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeDrawerTab, setActiveDrawerTab] = useState<DrawerTab>('score');
  const [copiedScript, setCopiedScript] = useState(false);

  const isDirect = finding.finalType === 'DIRECT';
  const isInferential = finding.finalType === 'INFERENTIAL';
  const t1QuoteText = finding.t1Grounding.verifiedQuote || finding.t1Grounding.requestedQuote;
  const t2QuoteText = finding.t2Grounding.verifiedQuote || finding.t2Grounding.requestedQuote;

  const accentBarClass = isDirect
    ? 'bg-[#EF4444] shadow-[0_0_16px_rgba(239,68,68,0.65)]'
    : isInferential
      ? 'bg-[#F59E0B] shadow-[0_0_16px_rgba(245,158,11,0.55)]'
      : 'bg-[#94A3B8] shadow-[0_0_10px_rgba(148,163,184,0.35)]';

  const typeBadgeClass = isDirect
    ? 'border-[#EF4444]/35 bg-[#EF4444]/[0.13] text-[#FCA5A5]'
    : isInferential
      ? 'border-[#F59E0B]/35 bg-[#F59E0B]/[0.13] text-[#FDE68A]'
      : 'border-[#94A3B8]/30 bg-[#94A3B8]/[0.12] text-[#CBD5E1]';

  const confidencePillClass = isDirect
    ? 'border-[#EF4444]/35 bg-[#EF4444]/[0.11] text-[#FCA5A5] hover:border-[#EF4444]/60 hover:bg-[#EF4444]/[0.18]'
    : isInferential
      ? 'border-[#F59E0B]/35 bg-[#F59E0B]/[0.11] text-[#FDE68A] hover:border-[#F59E0B]/60 hover:bg-[#F59E0B]/[0.18]'
      : 'border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] text-[#CBD5E1] hover:border-[#94A3B8]/55';

  const handleToggleConfidenceDrawer = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onSelect();
    if (!isExpanded) {
      setActiveDrawerTab('score');
      setIsExpanded(true);
    } else {
      setIsExpanded(false);
    }
  };

  const handleCopyFre613Script = async () => {
    const payload = formatFre613ScriptForCopy(finding);
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedScript(true);
      toast.success('FRE 613(b) cross-examination script copied to clipboard');
      window.setTimeout(() => setCopiedScript(false), 1800);
    } catch {
      toast.error('Unable to access clipboard in this browser context');
    }
  };

  const handlePinClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onTogglePin();
    if (isPinned) {
      toast.success(`Removed "${finding.topic}" from pinned cross-exam brief`);
    } else {
      toast.success(`Pinned "${finding.topic}" for cross-examination`);
    }
  };

  const handleDismissClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onDismissToSuppressed();
    toast.success(`Dismissed "${finding.topic}" to Suppressed Drawer`);
  };

  const handleOpenTab = (tab: DrawerTab) => {
    onSelect();
    setActiveDrawerTab(tab);
    setIsExpanded(true);
  };

  const hasNote = note.trim().length > 0;

  return (
    <Tooltip.Provider delayDuration={180}>
      <motion.article
        layout="position"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={onSelect}
        data-finding-id={finding.id}
        data-selected={isSelected ? 'true' : 'false'}
        className={cn(
          'obsidian-card group relative overflow-hidden rounded-xl transition-all duration-150 cursor-pointer',
          isSelected
            ? 'border-[#D6B26E]/50 ring-1 ring-[#D6B26E]/60 shadow-[0_0_32px_-12px_rgba(214,178,110,0.4),inset_0_1px_0_rgba(214,178,110,0.16)]'
            : 'hover:border-white/[0.14] hover:bg-[#131927]/95',
        )}
      >
        {/* 3px Glowing Left Semantic Accent Bar */}
        <div
          aria-hidden="true"
          className={cn('absolute inset-y-0 left-0 w-[3px]', accentBarClass)}
        />

        <div className="pl-4 pr-3.5 py-3.5 sm:pl-4.5 sm:pr-4">
          {/* Scannable Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {/* Rank Pill */}
              <span className="inline-flex h-5 min-w-[26px] items-center justify-center rounded border border-white/[0.09] bg-white/[0.04] px-1.5 font-mono text-[10.5px] font-semibold text-[#9BA4B5] tabular-nums">
                #{rank}
              </span>

              {/* Type Badge */}
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em]',
                  typeBadgeClass,
                )}
              >
                {isDirect ? (
                  <WarningOctagon size={12} weight="duotone" />
                ) : isInferential ? (
                  <GitBranch size={12} weight="duotone" />
                ) : (
                  <FunnelSimple size={12} weight="duotone" />
                )}
                <span>{finding.finalType.replace('_', ' ')}</span>
              </span>

              {/* Human-Readable Mechanism Chip */}
              <span className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#0B0F17] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1]">
                {MECHANISM_LABELS[finding.contradictionMechanism]}
              </span>

              {/* Impeachment Strength Badge */}
              <span
                className={cn(
                  'inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em]',
                  getStrengthPillClasses(finding.confidence.impeachmentStrength),
                )}
              >
                {finding.confidence.impeachmentStrength}
              </span>

              {/* Deterministic Override Champagne-Gold Micro-Pill */}
              {finding.overridden && (
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <span
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex cursor-help items-center gap-1 rounded-full border border-[#D6B26E]/45 bg-[#D6B26E]/[0.12] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#E5C585]"
                    >
                      <Sparkle size={10} weight="fill" className="text-[#D6B26E]" />
                      <span>Deterministic Override</span>
                    </span>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="top"
                      sideOffset={6}
                      className="z-50 max-w-[310px] rounded-xl border border-[#D6B26E]/35 bg-[#0D111A]/95 p-3 text-[11.5px] leading-relaxed text-[#CBD5E1] shadow-2xl backdrop-blur-xl"
                    >
                      <p className="font-mono text-[10.5px] font-semibold text-[#E5C585]">
                        LLM: {finding.llmCandidateType} → Engine: {finding.finalType} via{' '}
                        {finding.classification.ruleId}
                      </p>
                      <p className="mt-1 text-[#9BA4B5]">{finding.classification.reason}</p>
                      <Tooltip.Arrow className="fill-[#D6B26E]/40" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              )}
            </div>

            {/* Clickable Deterministic Confidence Pill */}
            <button
              type="button"
              onClick={handleToggleConfidenceDrawer}
              aria-expanded={isExpanded}
              aria-label={`Inspect ${finding.confidence.finalScore}% deterministic confidence breakdown`}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[12.5px] font-semibold tabular-nums transition-all duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/55',
                confidencePillClass,
              )}
            >
              <span>{finding.confidence.finalScore}%</span>
              <CaretDown
                size={12}
                weight="bold"
                className={cn(
                  'transition-transform duration-200',
                  isExpanded && 'rotate-180',
                )}
              />
            </button>
          </div>

          {/* Editorial Serif Topic Headline & Subject */}
          <div className="mt-2.5">
            <h3 className="font-serif text-[16px] sm:text-[17px] font-medium leading-snug tracking-[-0.01em] text-[#EDE9DF]">
              {finding.topic}
            </h3>
            <p className="mt-1 text-[12px] leading-relaxed text-[#8B95A9]">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#D6B26E]/85">
                {finding.subjectEntity}
              </span>
              <span className="mx-1.5 text-[#3C465C]">·</span>
              <span>{finding.legalSignificance}</span>
            </p>
          </div>

          {/* Side-by-Side Compact Verbatim Quote Comparison */}
          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {/* Deposition 1 Quote */}
            <div className="rounded-lg border border-white/[0.06] bg-[#090C12]/85 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7D879B]">
                  Deposition 1
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect();
                  }}
                  title="Jump to citation in Deposition 1"
                  className="inline-flex items-center gap-1 rounded border border-[#D6B26E]/25 bg-[#D6B26E]/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#E5C585] transition-colors hover:border-[#D6B26E]/55 hover:bg-[#D6B26E]/[0.15]"
                >
                  <LinkSimple size={10} weight="bold" />
                  <span>{finding.t1Grounding.citation}</span>
                </button>
              </div>
              {finding.t1ContextQuestion && (
                <p className="mt-1.5 line-clamp-1 text-[11px] text-[#667085]">
                  <span className="font-mono text-[10px] font-semibold text-[#7D879B]">Q:</span>{' '}
                  {finding.t1ContextQuestion}
                </p>
              )}
              <blockquote className="mt-1.5 text-[12.5px] leading-[1.6] text-[#E2E6EE]">
                &ldquo;{renderMarkedQuote(t1QuoteText, finding.t1Hedging.markers)}&rdquo;
              </blockquote>
            </div>

            {/* Deposition 2 Quote */}
            <div className="rounded-lg border border-white/[0.06] bg-[#090C12]/85 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.025)]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7D879B]">
                  Deposition 2
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect();
                  }}
                  title="Jump to citation in Deposition 2"
                  className="inline-flex items-center gap-1 rounded border border-[#D6B26E]/25 bg-[#D6B26E]/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#E5C585] transition-colors hover:border-[#D6B26E]/55 hover:bg-[#D6B26E]/[0.15]"
                >
                  <LinkSimple size={10} weight="bold" />
                  <span>{finding.t2Grounding.citation}</span>
                </button>
              </div>
              {finding.t2ContextQuestion && (
                <p className="mt-1.5 line-clamp-1 text-[11px] text-[#667085]">
                  <span className="font-mono text-[10px] font-semibold text-[#7D879B]">Q:</span>{' '}
                  {finding.t2ContextQuestion}
                </p>
              )}
              <blockquote className="mt-1.5 text-[12.5px] leading-[1.6] text-[#E2E6EE]">
                &ldquo;{renderMarkedQuote(t2QuoteText, finding.t2Hedging.markers)}&rdquo;
              </blockquote>
            </div>
          </div>

          {/* Quick Triage Actions Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Pin for Cross-Exam */}
              <button
                type="button"
                onClick={handlePinClick}
                aria-pressed={isPinned}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-all duration-150',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/50',
                  isPinned
                    ? 'border-[#34D399]/45 bg-[#10B981]/[0.14] text-[#6EE7B7] shadow-[0_0_16px_-6px_rgba(52,211,153,0.5)]'
                    : 'border-white/[0.08] bg-white/[0.025] text-[#9BA4B5] hover:border-[#34D399]/35 hover:bg-[#10B981]/[0.08] hover:text-[#6EE7B7]',
                )}
              >
                <BookmarkSimple size={13} weight={isPinned ? 'fill' : 'regular'} />
                <span>{isPinned ? 'Pinned' : 'Pin for Cross-Exam'}</span>
              </button>

              {/* Dismiss to Noise */}
              <button
                type="button"
                onClick={handleDismissClick}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.025] px-2.5 text-[11.5px] font-medium text-[#8B95A9] transition-all duration-150',
                  'hover:border-[#94A3B8]/35 hover:bg-[#94A3B8]/[0.10] hover:text-[#CBD5E1]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#94A3B8]/40',
                )}
              >
                <EyeSlash size={13} weight="regular" />
                <span>Dismiss to Noise</span>
              </button>

              {/* Quick Note indicator shortcut */}
              {hasNote && (
                <button
                  type="button"
                  onClick={() => handleOpenTab('notes')}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D6B26E]/30 bg-[#D6B26E]/[0.08] px-2 text-[11px] font-medium text-[#E5C585] hover:bg-[#D6B26E]/[0.14]"
                >
                  <NotePencil size={12} weight="duotone" />
                  <span>Note saved</span>
                </button>
              )}
            </div>

            {/* Expand / Collapse Analysis Drawer */}
            <button
              type="button"
              onClick={() => {
                onSelect();
                setIsExpanded((prev) => !prev);
              }}
              aria-expanded={isExpanded}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-all duration-150',
                isExpanded
                  ? 'border-[#D6B26E]/40 bg-[#D6B26E]/[0.11] text-[#F3D79B]'
                  : 'border-white/[0.08] bg-[#101521] text-[#CBD5E1] hover:border-[#D6B26E]/35 hover:text-[#EDE9DF]',
              )}
            >
              <SlidersHorizontal size={13} weight="duotone" className="text-[#D6B26E]" />
              <span>{isExpanded ? 'Hide Analysis' : 'Proof · FRE 613 · Rebuttal'}</span>
              <CaretDown
                size={11}
                weight="bold"
                className={cn(
                  'transition-transform duration-200',
                  isExpanded && 'rotate-180',
                )}
              />
            </button>
          </div>

          {/* Expandable 4-Tab Radix Tabs Drawer */}
          <AnimatePresence initial={false}>
            {isExpanded && (
              <motion.div
                key="drawer"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="overflow-hidden"
              >
                <div className="mt-3.5 border-t border-white/[0.07] pt-3.5">
                  <Tabs.Root
                    value={activeDrawerTab}
                    onValueChange={(value) => setActiveDrawerTab(value as DrawerTab)}
                  >
                    <Tabs.List
                      aria-label="Finding forensic analysis tabs"
                      className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-[#080B10] p-1 sm:grid-cols-4"
                    >
                      <Tabs.Trigger
                        value="score"
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-all',
                          'text-[#8B95A9] hover:text-[#EDE9DF]',
                          'data-[state=active]:border data-[state=active]:border-[#D6B26E]/35 data-[state=active]:bg-[#161C2B] data-[state=active]:text-[#F3D79B] data-[state=active]:shadow-[inset_0_1px_0_rgba(214,178,110,0.16)]',
                        )}
                      >
                        <SlidersHorizontal size={13} weight="duotone" />
                        <span>Score Proof</span>
                      </Tabs.Trigger>

                      <Tabs.Trigger
                        value="logic"
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-all',
                          'text-[#8B95A9] hover:text-[#EDE9DF]',
                          'data-[state=active]:border data-[state=active]:border-[#D6B26E]/35 data-[state=active]:bg-[#161C2B] data-[state=active]:text-[#F3D79B] data-[state=active]:shadow-[inset_0_1px_0_rgba(214,178,110,0.16)]',
                        )}
                      >
                        <Gavel size={13} weight="duotone" />
                        <span>Logic &amp; FRE 613</span>
                      </Tabs.Trigger>

                      <Tabs.Trigger
                        value="rebuttal"
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-all',
                          'text-[#8B95A9] hover:text-[#EDE9DF]',
                          'data-[state=active]:border data-[state=active]:border-[#D6B26E]/35 data-[state=active]:bg-[#161C2B] data-[state=active]:text-[#F3D79B] data-[state=active]:shadow-[inset_0_1px_0_rgba(214,178,110,0.16)]',
                        )}
                      >
                        <Scales size={13} weight="duotone" />
                        <span>Defense Rebuttal</span>
                      </Tabs.Trigger>

                      <Tabs.Trigger
                        value="notes"
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-all',
                          'text-[#8B95A9] hover:text-[#EDE9DF]',
                          'data-[state=active]:border data-[state=active]:border-[#D6B26E]/35 data-[state=active]:bg-[#161C2B] data-[state=active]:text-[#F3D79B] data-[state=active]:shadow-[inset_0_1px_0_rgba(214,178,110,0.16)]',
                        )}
                      >
                        <NotePencil size={13} weight="duotone" />
                        <span>Attorney Notes</span>
                        {hasNote && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#D6B26E]" />
                        )}
                      </Tabs.Trigger>
                    </Tabs.List>

                    {/* Tab 1: Deterministic 6-Factor Confidence Breakdown */}
                    <Tabs.Content value="score" className="mt-3 outline-none">
                      <ConfidenceBreakdown finding={finding} />
                    </Tabs.Content>

                    {/* Tab 2: Visual Logical Proof Chain & FRE 613(b) Cross-Exam Script */}
                    <Tabs.Content value="logic" className="mt-3 space-y-3 outline-none">
                      {/* Logical Proof Chain */}
                      <div className="rounded-xl border border-white/[0.07] bg-[#090C12]/90 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#D6B26E]">
                            <GitBranch size={14} weight="duotone" />
                            <span>Logical Contradiction Proof Chain</span>
                          </span>
                          <span className="font-mono text-[10px] text-[#7D879B]">
                            {finding.inferenceChain.bridgingAssumption
                              ? '1-Hop Inferential Chain'
                              : '0-Hop Direct Clash'}
                          </span>
                        </div>

                        <div className="mt-3 space-y-2">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="rounded-lg border border-white/[0.06] bg-[#0E131D] p-2.5">
                              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#7D879B]">
                                Premise 1 · Dep 1
                              </span>
                              <p className="mt-1 text-[12px] leading-relaxed text-[#E2E6EE]">
                                {finding.inferenceChain.premise1}
                              </p>
                            </div>
                            <div className="rounded-lg border border-white/[0.06] bg-[#0E131D] p-2.5">
                              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#7D879B]">
                                Premise 2 · Dep 2
                              </span>
                              <p className="mt-1 text-[12px] leading-relaxed text-[#E2E6EE]">
                                {finding.inferenceChain.premise2}
                              </p>
                            </div>
                          </div>

                          {finding.inferenceChain.bridgingAssumption && (
                            <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/[0.07] p-2.5">
                              <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#FCD34D]">
                                <Lightning size={11} weight="duotone" />
                                <span>Bridging Assumption</span>
                              </span>
                              <p className="mt-1 text-[12px] leading-relaxed text-[#FDE68A]">
                                {finding.inferenceChain.bridgingAssumption}
                              </p>
                            </div>
                          )}

                          <div
                            className={cn(
                              'rounded-lg border p-2.5',
                              isDirect
                                ? 'border-[#EF4444]/35 bg-[#EF4444]/[0.09]'
                                : 'border-[#F59E0B]/35 bg-[#F59E0B]/[0.09]',
                            )}
                          >
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em]',
                                isDirect ? 'text-[#FCA5A5]' : 'text-[#FDE68A]',
                              )}
                            >
                              <ArrowRight size={11} weight="bold" />
                              <span>Conflict Conclusion</span>
                            </span>
                            <p className="mt-1 text-[12.5px] font-medium leading-relaxed text-[#EDE9DF]">
                              {finding.inferenceChain.conflictConclusion}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Courtroom FRE 613(b) Commit / Credit / Confront Script */}
                      <div className="rounded-xl border border-[#D6B26E]/25 bg-[#090C12]/90 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ChatTeardropText
                              size={15}
                              weight="duotone"
                              className="text-[#D6B26E]"
                            />
                            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E5C585]">
                              FRE 613(b) Cross-Examination Script
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={handleCopyFre613Script}
                            className={cn(
                              'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-all duration-150',
                              copiedScript
                                ? 'border-[#34D399]/40 bg-[#10B981]/[0.14] text-[#6EE7B7]'
                                : 'border-[#D6B26E]/35 bg-[#D6B26E]/[0.11] text-[#F3D79B] hover:border-[#D6B26E]/60 hover:bg-[#D6B26E]/[0.18]',
                            )}
                          >
                            {copiedScript ? (
                              <>
                                <Check size={13} weight="bold" />
                                <span>Copied Script</span>
                              </>
                            ) : (
                              <>
                                <Copy size={13} weight="regular" />
                                <span>Copy Script</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="mt-3 space-y-2">
                          {[
                            {
                              step: '01',
                              label: 'COMMIT',
                              subtitle: 'Lock in current testimony',
                              text: finding.impeachmentScript.commit,
                              badgeClass: 'border-[#D6B26E]/35 bg-[#D6B26E]/[0.12] text-[#E5C585]',
                            },
                            {
                              step: '02',
                              label: 'CREDIT',
                              subtitle: 'Validate prior sworn oath',
                              text: finding.impeachmentScript.credit,
                              badgeClass: 'border-[#94A3B8]/30 bg-[#94A3B8]/[0.10] text-[#CBD5E1]',
                            },
                            {
                              step: '03',
                              label: 'CONFRONT',
                              subtitle: 'Read verbatim prior impeachment',
                              text: finding.impeachmentScript.confront,
                              badgeClass: isDirect
                                ? 'border-[#EF4444]/40 bg-[#EF4444]/[0.13] text-[#FCA5A5]'
                                : 'border-[#F59E0B]/40 bg-[#F59E0B]/[0.13] text-[#FDE68A]',
                            },
                          ].map((phase) => (
                            <div
                              key={phase.label}
                              className="rounded-lg border border-white/[0.06] bg-[#0D111A] p-2.5"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold tracking-[0.08em]',
                                    phase.badgeClass,
                                  )}
                                >
                                  <span>{phase.step}</span>
                                  <span>{phase.label}</span>
                                </span>
                                <span className="text-[11px] text-[#667085]">
                                  {phase.subtitle}
                                </span>
                              </div>
                              <p className="mt-1.5 font-serif text-[13.5px] leading-relaxed text-[#EDE9DF]">
                                &ldquo;{phase.text}&rdquo;
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </Tabs.Content>

                    {/* Tab 3: Defense Rebuttal & Counter-Impeachment Strategy */}
                    <Tabs.Content value="rebuttal" className="mt-3 space-y-3 outline-none">
                      <div className="rounded-xl border border-white/[0.07] bg-[#090C12]/90 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#CBD5E1]">
                            <Scales size={14} weight="duotone" className="text-[#D6B26E]" />
                            <span>Adversarial Defense Reconciler Stress-Test</span>
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-[#9BA4B5]">
                              {RECONCILIATION_BASIS_LABELS[finding.defenseRebuttal.reconciliationBasis]}
                            </span>
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
                                finding.defenseRebuttal.reconcilable
                                  ? 'border-[#F59E0B]/35 bg-[#F59E0B]/[0.11] text-[#FCD34D]'
                                  : 'border-[#34D399]/35 bg-[#10B981]/[0.11] text-[#6EE7B7]',
                              )}
                            >
                              {finding.defenseRebuttal.reconcilable ? (
                                <>
                                  <ShieldWarning size={11} weight="duotone" />
                                  <span>Reconcilable Escape Path</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck size={11} weight="duotone" />
                                  <span>Irreconcilable Under Oath</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Opposing Counsel's Strongest Argument */}
                        <div className="rounded-lg border border-[#F59E0B]/25 bg-[#F59E0B]/[0.05] p-3">
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#FCD34D]">
                            Opposing Counsel&apos;s Strongest Rehabilitation Argument
                          </span>
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#E2E6EE]">
                            {finding.defenseRebuttal.defenseArgument}
                          </p>
                        </div>

                        {/* Counter-Impeachment Tip */}
                        <div className="rounded-lg border border-[#34D399]/30 bg-[#10B981]/[0.07] p-3">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6EE7B7]">
                            <Gavel size={12} weight="duotone" />
                            <span>Counter-Impeachment Tactical Tip</span>
                          </span>
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#EDE9DF]">
                            {finding.defenseRebuttal.counterImpeachmentTip}
                          </p>
                        </div>
                      </div>
                    </Tabs.Content>

                    {/* Tab 4: Persistent Attorney Notes */}
                    <Tabs.Content value="notes" className="mt-3 outline-none">
                      <div className="rounded-xl border border-white/[0.07] bg-[#090C12]/90 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`attorney-note-${finding.id}`}
                            className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#D6B26E]"
                          >
                            <NotePencil size={13} weight="duotone" />
                            <span>Trial Counsel Preparation Notes</span>
                          </label>
                          <span className="font-mono text-[10px] text-[#667085] tabular-nums">
                            {note.length} chars · Auto-saved per case
                          </span>
                        </div>
                        <textarea
                          id={`attorney-note-${finding.id}`}
                          value={note}
                          onChange={(e) => onNoteChange(e.target.value)}
                          rows={4}
                          placeholder="Add cross-examination sequence notes, corroborating exhibit IDs (e.g., Ex. 14 email header), or witness demeanor reminders..."
                          className={cn(
                            'mt-2.5 w-full resize-y rounded-lg border border-white/[0.08] bg-[#0D111A] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#EDE9DF] placeholder:text-[#556075]',
                            'focus:border-[#D6B26E]/55 focus:outline-none focus:ring-2 focus:ring-[#D6B26E]/25',
                          )}
                        />
                      </div>
                    </Tabs.Content>
                  </Tabs.Root>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.article>
    </Tooltip.Provider>
  );
}
