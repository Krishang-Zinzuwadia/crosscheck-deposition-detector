'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowClockwise,
  CaretDown,
  Check,
  Export,
  FilePlus,
  Scales,
  ShieldCheck,
  SlidersHorizontal,
  UploadSimple,
} from '@phosphor-icons/react';
import type {
  ExecutionMode,
  HealthResponse,
  SampleCase,
} from '@/engine/types';
import { cn } from '@/lib/cn';

export interface TopBarProps {
  cases: SampleCase[];
  activeCaseId: string | null;
  isCustomTranscript?: boolean;
  witnessName?: string | null;
  elapsedLabel?: string | null;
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
  onReAnalyze: () => void;
}

function getEngineLabel(
  mode: ExecutionMode | null,
  health?: HealthResponse | null
): { label: string; dotClass: string; detail: string } {
  if (mode === 'live_openai') {
    return {
      label: 'OpenAI live',
      dotClass: 'bg-[#3FB984]',
      detail: 'OpenAI structured extraction + deterministic symbolic judge',
    };
  }
  if (mode === 'live_claude') {
    return {
      label: 'Claude live',
      dotClass: 'bg-[#C9A45A]',
      detail: 'Claude structured extraction + deterministic symbolic judge',
    };
  }
  if (mode === 'local_heuristic') {
    return {
      label: 'Local engine',
      dotClass: 'bg-[#8F8A84]',
      detail: 'Zero-key deterministic heuristic extraction + symbolic judge',
    };
  }
  if (mode === 'deterministic_replay') {
    return {
      label: 'Replay mode',
      dotClass: 'bg-[#C9A45A]',
      detail: 'Verified Stage 2 fixture + live Stage 3 deterministic scoring',
    };
  }
  if (health?.hasOpenAiKey) {
    return {
      label: 'OpenAI ready',
      dotClass: 'bg-[#3FB984]',
      detail: 'Server OPENAI_API_KEY configured',
    };
  }
  return {
    label: 'Replay mode',
    dotClass: 'bg-[#C9A45A]',
    detail: 'Click to configure OpenAI or Claude key',
  };
}

export function TopBar({
  cases,
  activeCaseId,
  isCustomTranscript = false,
  witnessName,
  elapsedLabel,
  executionMode,
  modelUsed,
  health,
  overrideCount,
  hasReport,
  isAnalyzing = false,
  onSelectCase,
  onSelectCustomTranscript,
  onOpenTranscriptInput,
  onOpenSettings,
  onOpenAuditLog,
  onOpenExportBrief,
  onReAnalyze,
}: TopBarProps) {
  const activeCase = isCustomTranscript
    ? null
    : cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null;

  const engineInfo = getEngineLabel(executionMode, health);

  return (
    <header className="no-print h-[56px] shrink-0 bg-[#0C0A08] border-b border-[#25211C] px-4 lg:px-6 flex items-center justify-between gap-4 z-30">
      {/* Left: Brand mark + Case Switcher + Witness context */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="h-7 w-7 rounded-[6px] bg-[#171411] border border-[#2D2720] flex items-center justify-center">
            <Scales size={15} weight="duotone" className="text-[#C9A45A]" />
          </div>
          <span className="font-serif text-[18px] font-medium tracking-[-0.015em] text-[#F2EFE9]">
            CrossCheck
          </span>
        </div>

        <span className="h-4 w-px bg-[#28231E] shrink-0" aria-hidden="true" />

        {/* Radix Case Switcher */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Select legal case"
              className="btn-tactile flex items-center gap-2 h-8 px-2.5 rounded-[6px] bg-[#141210] hover:bg-[#1B1814] border border-[#26221D] text-[13px] font-medium text-[#F2EFE9] min-w-0 max-w-[280px] sm:max-w-[340px]"
            >
              <span className="truncate">
                {isCustomTranscript
                  ? witnessName
                    ? `Custom: ${witnessName}`
                    : 'Custom deposition'
                  : activeCase?.title ?? 'Select case'}
              </span>
              {!isCustomTranscript && activeCase && (
                <span className="hidden md:inline text-[#7E7871] font-normal truncate">
                  · {activeCase.witnessName}
                </span>
              )}
              <CaretDown size={13} weight="regular" className="text-[#8A847C] shrink-0 ml-auto" />
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={6}
              className="z-50 w-[360px] rounded-[8px] bg-[#141210] border border-[#2D2822] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.65)]"
            >
              <div className="px-2.5 py-1.5 text-[12px] font-medium text-[#7B756D]">
                Benchmark depositions ({cases.length})
              </div>
              {cases.map((c) => {
                const isSelected = !isCustomTranscript && c.id === activeCaseId;
                return (
                  <DropdownMenu.Item
                    key={c.id}
                    onSelect={() => onSelectCase(c.id)}
                    className={cn(
                      'flex items-start justify-between gap-3 rounded-[6px] px-2.5 py-2 cursor-pointer outline-none transition-colors',
                      isSelected
                        ? 'bg-[#1F1B17] text-[#F2EFE9]'
                        : 'text-[#D8D3CA] hover:bg-[#1A1714] focus:bg-[#1A1714]'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-[#F2EFE9] truncate">
                          {c.title}
                        </span>
                        <span className="text-[11px] text-[#8E8880] shrink-0">
                          {c.category}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#8A847C] truncate mt-0.5">
                        {c.witnessName} · {c.description}
                      </p>
                    </div>
                    {isSelected && (
                      <Check size={14} weight="bold" className="text-[#C9A45A] shrink-0 mt-0.5" />
                    )}
                  </DropdownMenu.Item>
                );
              })}

              <DropdownMenu.Separator className="my-1.5 h-px bg-[#26221D]" />

              <DropdownMenu.Item
                onSelect={onSelectCustomTranscript}
                className="flex items-center gap-2 rounded-[6px] px-2.5 py-2 text-[13px] font-medium text-[#C9A45A] hover:bg-[#1A1714] focus:bg-[#1A1714] cursor-pointer outline-none"
              >
                <FilePlus size={15} weight="regular" />
                <span>Paste or upload custom transcripts...</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        {elapsedLabel && (
          <span className="hidden xl:inline text-[12px] font-mono text-[#7A746C] shrink-0">
            {elapsedLabel}
          </span>
        )}
      </div>

      {/* Right: Quiet secondary controls + ONE primary gold CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenTranscriptInput}
          className="btn-tactile h-8 px-2.5 rounded-[6px] text-[13px] font-medium text-[#BDB7AE] hover:text-[#F2EFE9] hover:bg-[#171411] flex items-center gap-1.5"
        >
          <UploadSimple size={15} weight="regular" />
          <span className="hidden sm:inline">Edit / upload</span>
        </button>

        <button
          type="button"
          onClick={onOpenAuditLog}
          disabled={!hasReport}
          className="btn-tactile h-8 px-2.5 rounded-[6px] text-[13px] font-medium text-[#BDB7AE] hover:text-[#F2EFE9] hover:bg-[#171411] disabled:opacity-40 flex items-center gap-1.5"
        >
          <ShieldCheck size={15} weight="regular" />
          <span className="hidden md:inline">Audit</span>
          {overrideCount > 0 && (
            <span className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-[4px] bg-[#221D16] text-[#C9A45A] border border-[#3B3122]">
              {overrideCount}
            </span>
          )}
        </button>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-tactile h-8 px-2.5 rounded-[6px] text-[13px] font-medium text-[#BDB7AE] hover:text-[#F2EFE9] hover:bg-[#171411] flex items-center gap-1.5"
            >
              <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', engineInfo.dotClass)} />
              <span className="hidden lg:inline">{engineInfo.label}</span>
              <SlidersHorizontal size={14} weight="regular" className="text-[#8A847C]" />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="z-50 max-w-[260px] rounded-[6px] bg-[#181512] border border-[#2E2923] px-2.5 py-1.5 text-[12px] text-[#DED9D0] shadow-lg"
            >
              <p className="font-medium text-[#F2EFE9]">{engineInfo.label}</p>
              <p className="text-[#948E86] mt-0.5">{engineInfo.detail}</p>
              {modelUsed && (
                <p className="font-mono text-[11px] text-[#7D776F] mt-1">{modelUsed}</p>
              )}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={onReAnalyze}
              disabled={isAnalyzing}
              aria-label="Re-analyze transcripts"
              className="btn-tactile h-8 w-8 rounded-[6px] text-[#BDB7AE] hover:text-[#F2EFE9] hover:bg-[#171411] disabled:opacity-50 flex items-center justify-center"
            >
              <ArrowClockwise
                size={15}
                weight="regular"
                className={cn(isAnalyzing && 'animate-spin text-[#C9A45A]')}
              />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="z-50 rounded-[6px] bg-[#181512] border border-[#2E2923] px-2.5 py-1 text-[12px] text-[#F2EFE9]"
            >
              Re-run verification pipeline
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <span className="h-4 w-px bg-[#28231E] mx-0.5 shrink-0" aria-hidden="true" />

        {/* THE ONE filled primary CTA in the header */}
        <button
          type="button"
          onClick={onOpenExportBrief}
          disabled={!hasReport}
          className="btn-tactile h-8 px-3.5 rounded-[6px] bg-[#C9A45A] hover:bg-[#D8B56D] text-[#0C0A08] disabled:opacity-40 text-[13px] font-semibold flex items-center gap-1.5"
        >
          <Export size={14} weight="bold" />
          <span>Export brief</span>
        </button>
      </div>
    </header>
  );
}
