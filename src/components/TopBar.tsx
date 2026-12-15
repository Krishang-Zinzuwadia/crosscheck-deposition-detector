'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  CaretDown,
  Check,
  Export,
  FileText,
  Plus,
  Scales,
  ShieldCheck,
  UploadSimple,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { ExecutionMode, HealthResponse, SampleCase } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface TopBarProps {
  cases: SampleCase[];
  activeCaseId: string | null;
  isCustomTranscript?: boolean;
  executionMode: ExecutionMode | null;
  modelUsed?: string | null;
  health?: HealthResponse | null;
  overrideCount: number;
  hasReport: boolean;
  isAnalyzing?: boolean;
  onSelectCase: (caseId: string) => void;
  onSelectCustomTranscript: () => void;
  onOpenTranscriptInput: () => void;
  onOpenSettings: () => void;
  onOpenAuditLog: () => void;
  onOpenExportBrief: () => void;
}

interface EngineStatusMeta {
  label: string;
  shortLabel: string;
  description: string;
  dotClass: string;
  pulseClass: string;
  pillClass: string;
  shouldPulse: boolean;
}

function resolveEngineStatus(
  executionMode: ExecutionMode | null,
  health?: HealthResponse | null,
  modelUsed?: string | null,
): EngineStatusMeta {
  const effectiveMode: ExecutionMode =
    executionMode ??
    (health?.activeDefaultProvider === 'openai'
      ? 'live_openai'
      : health?.activeDefaultProvider === 'anthropic'
        ? 'live_claude'
        : 'deterministic_replay');

  switch (effectiveMode) {
    case 'live_openai':
      return {
        label: 'OpenAI Live',
        shortLabel: 'OpenAI',
        description: `Live OpenAI extraction (${modelUsed ?? health?.defaultOpenAiModel ?? 'gpt-4.1'}) paired with Stage 3 deterministic verification.`,
        dotClass: 'bg-[#34D399]',
        pulseClass: 'bg-[#34D399]/60',
        pillClass:
          'border-[#34D399]/25 bg-[#10B981]/[0.09] text-[#6EE7B7] hover:border-[#34D399]/45 hover:bg-[#10B981]/[0.14]',
        shouldPulse: true,
      };
    case 'live_claude':
      return {
        label: 'Claude Live',
        shortLabel: 'Claude',
        description: `Live Anthropic Claude extraction (${modelUsed ?? health?.defaultAnthropicModel ?? 'claude-sonnet'}) paired with Stage 3 deterministic verification.`,
        dotClass: 'bg-[#FBBF24]',
        pulseClass: 'bg-[#FBBF24]/60',
        pillClass:
          'border-[#F59E0B]/30 bg-[#F59E0B]/[0.10] text-[#FCD34D] hover:border-[#F59E0B]/50 hover:bg-[#F59E0B]/[0.15]',
        shouldPulse: true,
      };
    case 'deterministic_replay':
      return {
        label: 'Deterministic Replay',
        shortLabel: 'Replay',
        description:
          'Benchmark fixture extraction running live through the Stage 3 deterministic verifier and 6-factor scoring engine.',
        dotClass: 'bg-[#D6B26E]',
        pulseClass: 'bg-[#D6B26E]/55',
        pillClass:
          'border-[#D6B26E]/30 bg-[#D6B26E]/[0.09] text-[#E5C585] hover:border-[#D6B26E]/50 hover:bg-[#D6B26E]/[0.14]',
        shouldPulse: false,
      };
    case 'local_heuristic':
      return {
        label: 'Local Mode',
        shortLabel: 'Local',
        description:
          'Offline local heuristic candidate extraction with full Stage 3 deterministic grounding, adjudication, and confidence scoring.',
        dotClass: 'bg-[#94A3B8]',
        pulseClass: 'bg-[#94A3B8]/50',
        pillClass:
          'border-[#94A3B8]/25 bg-[#94A3B8]/[0.09] text-[#CBD5E1] hover:border-[#94A3B8]/40 hover:bg-[#94A3B8]/[0.14]',
        shouldPulse: false,
      };
  }
}

export function TopBar({
  cases,
  activeCaseId,
  isCustomTranscript = false,
  executionMode,
  modelUsed = null,
  health = null,
  overrideCount,
  hasReport,
  isAnalyzing = false,
  onSelectCase,
  onSelectCustomTranscript,
  onOpenTranscriptInput,
  onOpenSettings,
  onOpenAuditLog,
  onOpenExportBrief,
}: TopBarProps) {
  const activeCase = !isCustomTranscript
    ? (cases.find((item) => item.id === activeCaseId) ?? null)
    : null;
  const status = resolveEngineStatus(executionMode, health, modelUsed);

  return (
    <Tooltip.Provider delayDuration={180}>
      <header
        data-no-print="true"
        className="no-print sticky top-0 z-40 h-[60px] w-full border-b border-white/[0.07] bg-[#07090D]/85 backdrop-blur-xl shadow-[0_1px_0_rgba(255,255,255,0.03),0_12px_32px_-20px_rgba(0,0,0,0.9)]"
      >
        <div className="mx-auto flex h-full max-w-[1680px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Left: Brand Monogram + Case Selector */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="flex shrink-0 items-center gap-2.5">
              <motion.div
                whileHover={{ scale: 1.03 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#D6B26E]/35 bg-gradient-to-b from-[#1B2130] to-[#0D111A] shadow-[inset_0_1px_0_rgba(214,178,110,0.28),0_4px_14px_-4px_rgba(214,178,110,0.2)]"
              >
                <Scales size={19} weight="duotone" className="text-[#D6B26E]" />
              </motion.div>
              <div className="flex flex-col leading-none">
                <span className="font-serif text-[20px] font-medium tracking-[-0.02em] text-[#EDE9DF]">
                  CrossCheck
                </span>
                <span className="mt-0.5 hidden font-mono text-[9px] uppercase tracking-[0.2em] text-[#D6B26E]/75 xl:block">
                  Impeachment Engine
                </span>
              </div>
            </div>

            <div className="hidden h-5 w-px bg-white/[0.08] sm:block" />

            {/* Radix Case Selector Dropdown */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="Select deposition case"
                  className={cn(
                    'group flex h-9 max-w-[240px] sm:max-w-[330px] items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0E121B]/90 px-3 text-left transition-all duration-150',
                    'hover:border-[#D6B26E]/40 hover:bg-[#141A27] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/50',
                    'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
                  )}
                >
                  <FileText
                    size={15}
                    weight="duotone"
                    className="shrink-0 text-[#D6B26E]/85 transition-colors group-hover:text-[#E5C585]"
                  />
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-serif text-[14px] font-medium text-[#EDE9DF]">
                      {activeCase ? activeCase.shortTitle : 'Custom Transcript'}
                    </span>
                    {activeCase && (
                      <span className="hidden truncate rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-[#9BA4B5] md:inline-block">
                        {activeCase.witnessName}
                      </span>
                    )}
                  </div>
                  <CaretDown
                    size={13}
                    weight="bold"
                    className="ml-auto shrink-0 text-[#667085] transition-transform duration-150 group-data-[state=open]:rotate-180 group-hover:text-[#EDE9DF]"
                  />
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={8}
                  className="z-50 w-[340px] sm:w-[420px] rounded-xl border border-[#222A3C] bg-[#0D111A]/95 p-1.5 text-[#EDE9DF] backdrop-blur-2xl shadow-[0_24px_60px_-14px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.05)] animate-in fade-in-0 zoom-in-95"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5">
                    <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#667085]">
                      Benchmark Legal Cases
                    </span>
                    <span className="font-mono text-[10px] text-[#9BA4B5] tabular-nums">
                      {cases.length} matters
                    </span>
                  </div>

                  <div className="max-h-[360px] space-y-0.5 overflow-y-auto obsidian-scroll pr-0.5">
                    {cases.map((sampleCase) => {
                      const isSelected = !isCustomTranscript && sampleCase.id === activeCaseId;
                      return (
                        <DropdownMenu.Item
                          key={sampleCase.id}
                          onSelect={() => onSelectCase(sampleCase.id)}
                          className={cn(
                            'group relative flex cursor-pointer flex-col gap-1 rounded-lg px-2.5 py-2 outline-none transition-colors',
                            isSelected
                              ? 'bg-[#161C2B] border border-[#D6B26E]/30 shadow-[inset_0_1px_0_rgba(214,178,110,0.12)]'
                              : 'border border-transparent hover:bg-[#131826] focus:bg-[#131826]',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-serif text-[14.5px] font-medium text-[#EDE9DF]">
                                  {sampleCase.shortTitle}
                                </span>
                                <span className="shrink-0 text-[11.5px] text-[#9BA4B5]">
                                  {sampleCase.witnessName}
                                </span>
                              </div>
                            </div>
                            {isSelected && (
                              <Check
                                size={15}
                                weight="bold"
                                className="mt-0.5 shrink-0 text-[#D6B26E]"
                              />
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center rounded border border-[#D6B26E]/20 bg-[#D6B26E]/[0.08] px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.06em] text-[#E5C585]">
                              {sampleCase.category}
                            </span>
                            <span className="font-mono text-[10px] text-[#667085]">
                              {sampleCase.caseNumber}
                            </span>
                          </div>

                          <p className="line-clamp-1 text-[11.5px] text-[#7D879B]">
                            {sampleCase.description}
                          </p>
                        </DropdownMenu.Item>
                      );
                    })}
                  </div>

                  <DropdownMenu.Separator className="my-1.5 h-px bg-white/[0.07]" />

                  <DropdownMenu.Item
                    onSelect={onSelectCustomTranscript}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 outline-none transition-colors',
                      isCustomTranscript
                        ? 'bg-[#161C2B] border border-[#D6B26E]/35 text-[#E5C585]'
                        : 'border border-transparent text-[#EDE9DF] hover:bg-[#141A27] focus:bg-[#141A27]',
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[#D6B26E]/30 bg-[#D6B26E]/10 text-[#D6B26E]">
                        <Plus size={14} weight="bold" />
                      </span>
                      <div className="flex flex-col">
                        <span className="text-[13px] font-medium text-[#EDE9DF]">
                          Custom Transcript
                        </span>
                        <span className="text-[11px] text-[#7D879B]">
                          Paste text or upload .txt, .docx, .pdf depositions
                        </span>
                      </div>
                    </div>
                    {isCustomTranscript && (
                      <Check size={15} weight="bold" className="shrink-0 text-[#D6B26E]" />
                    )}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>

          {/* Right: Actions & Status */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Edit / Upload Ghost Button */}
            <button
              type="button"
              onClick={onOpenTranscriptInput}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#101521]/85 px-3 text-[12.5px] font-medium text-[#D6D9E0] transition-all duration-150',
                'hover:border-white/[0.18] hover:bg-[#161C2B] hover:text-[#EDE9DF]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/50',
                'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
              )}
            >
              <UploadSimple size={15} weight="regular" className="text-[#9BA4B5]" />
              <span className="hidden md:inline">Edit / Upload</span>
            </button>

            {/* Engine Status Pill (Opens Settings) */}
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className={cn(
                    'inline-flex h-9 items-center gap-2 rounded-lg border px-2.5 sm:px-3 text-[12px] font-medium transition-all duration-150',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/50',
                    status.pillClass,
                  )}
                >
                  <span className="relative flex h-2 w-2 shrink-0">
                    {(status.shouldPulse || isAnalyzing) && (
                      <span
                        className={cn(
                          'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75',
                          status.pulseClass,
                        )}
                      />
                    )}
                    <span
                      className={cn(
                        'relative inline-flex h-2 w-2 rounded-full',
                        status.dotClass,
                      )}
                    />
                  </span>
                  <span className="hidden lg:inline">{status.label}</span>
                  <span className="lg:hidden">{status.shortLabel}</span>
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="bottom"
                  sideOffset={8}
                  className="z-50 max-w-[280px] rounded-lg border border-[#222A3C] bg-[#0E121B]/95 px-3 py-2 text-[11.5px] leading-relaxed text-[#CBD5E1] shadow-2xl backdrop-blur-xl"
                >
                  <p className="font-medium text-[#EDE9DF]">{status.label}</p>
                  <p className="mt-0.5 text-[#9BA4B5]">{status.description}</p>
                  <p className="mt-1.5 font-mono text-[10px] uppercase tracking-wider text-[#D6B26E]">
                    Click to configure engine &amp; keys
                  </p>
                  <Tooltip.Arrow className="fill-[#222A3C]" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            {/* Audit Log Button with Override Counter */}
            <button
              type="button"
              onClick={onOpenAuditLog}
              disabled={!hasReport}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#101521]/85 px-2.5 sm:px-3 text-[12.5px] font-medium text-[#D6D9E0] transition-all duration-150',
                'hover:border-[#D6B26E]/35 hover:bg-[#161C2B] hover:text-[#EDE9DF]',
                'disabled:cursor-not-allowed disabled:opacity-45',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B26E]/50',
                'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]',
              )}
            >
              <ShieldCheck size={15} weight="duotone" className="text-[#D6B26E]" />
              <span className="hidden sm:inline">Audit Log</span>
              {overrideCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-[#D6B26E]/40 bg-[#D6B26E]/15 px-1 font-mono text-[10px] font-semibold text-[#E5C585] tabular-nums">
                  {overrideCount}
                </span>
              )}
            </button>

            {/* Primary Champagne-Gold Export Brief CTA */}
            <motion.button
              type="button"
              whileHover={hasReport ? { y: -0.5 } : undefined}
              whileTap={hasReport ? { scale: 0.985 } : undefined}
              onClick={onOpenExportBrief}
              disabled={!hasReport}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#D6B26E] px-3 sm:px-3.5 text-[12.5px] font-semibold text-[#090B0F] transition-colors duration-150',
                'hover:bg-[#E5C585] active:bg-[#C6A15D]',
                'disabled:cursor-not-allowed disabled:opacity-40',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C585] focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090D]',
                'shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(214,178,110,0.55)]',
              )}
            >
              <Export size={15} weight="bold" className="text-[#090B0F]" />
              <span className="hidden sm:inline">Export Brief</span>
            </motion.button>
          </div>
        </div>
      </header>
    </Tooltip.Provider>
  );
}
