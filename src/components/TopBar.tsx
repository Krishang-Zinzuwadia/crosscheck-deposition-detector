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

function getEngineBadge(
  mode: ExecutionMode | null,
  health?: HealthResponse | null
): { label: string; dot: string; detail: string } {
  if (mode === 'live_openai') {
    return {
      label: 'OpenAI',
      dot: 'bg-emerald-400',
      detail: 'Live OpenAI extraction + deterministic verification',
    };
  }
  if (mode === 'live_claude') {
    return {
      label: 'Claude',
      dot: 'bg-blue-400',
      detail: 'Live Claude extraction + deterministic verification',
    };
  }
  if (mode === 'local_heuristic') {
    return {
      label: 'Local',
      dot: 'bg-zinc-400',
      detail: 'Zero-key heuristic extraction + deterministic verification',
    };
  }
  if (mode === 'deterministic_replay') {
    return {
      label: 'Replay',
      dot: 'bg-blue-400',
      detail: 'Benchmark extraction + live deterministic verification',
    };
  }
  if (health?.hasOpenAiKey) {
    return {
      label: 'OpenAI',
      dot: 'bg-emerald-400',
      detail: 'Server OPENAI_API_KEY configured',
    };
  }
  return {
    label: 'Replay',
    dot: 'bg-blue-400',
    detail: 'Configure OpenAI or Claude API key',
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

  const engine = getEngineBadge(executionMode, health);

  return (
    <header className="no-print h-12 shrink-0 bg-[#09090B] border-b border-[#1E1E24] px-3.5 flex items-center justify-between gap-3 z-30">
      {/* Left: Linear-style breadcrumb brand + case picker */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-6 w-6 rounded-[5px] bg-[#141418] border border-[#26262E] flex items-center justify-center">
            <Scales size={13} weight="regular" className="text-zinc-200" />
          </div>
          <span className="text-[13.5px] font-semibold tracking-[-0.02em] text-zinc-100">
            CrossCheck
          </span>
        </div>

        <span className="text-zinc-700 text-[14px] select-none">/</span>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Select legal case"
              className="btn-tactile flex items-center gap-1.5 h-7 px-2 rounded-[5px] hover:bg-[#16161B] text-[13px] font-medium text-zinc-200 min-w-0 max-w-[260px] sm:max-w-[360px]"
            >
              <span className="truncate">
                {isCustomTranscript
                  ? witnessName
                    ? `Custom: ${witnessName}`
                    : 'Custom deposition'
                  : activeCase?.title ?? 'Select case'}
              </span>
              {!isCustomTranscript && activeCase && (
                <span className="hidden md:inline text-zinc-500 font-normal truncate">
                  ({activeCase.witnessName})
                </span>
              )}
              <CaretDown size={12} weight="bold" className="text-zinc-500 shrink-0" />
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={6}
              className="z-50 w-[370px] rounded-[8px] bg-[#111114] border border-[#26262E] p-1 shadow-[0_16px_40px_rgba(0,0,0,0.65)]"
            >
              <div className="px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-500">
                Benchmark cases
              </div>
              {cases.map((c) => {
                const isSelected = !isCustomTranscript && c.id === activeCaseId;
                return (
                  <DropdownMenu.Item
                    key={c.id}
                    onSelect={() => onSelectCase(c.id)}
                    className={cn(
                      'flex items-start justify-between gap-2.5 rounded-[5px] px-2.5 py-2 cursor-pointer outline-none transition-colors',
                      isSelected
                        ? 'bg-[#1B1B22] text-zinc-100'
                        : 'text-zinc-300 hover:bg-[#17171D] focus:bg-[#17171D]'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-zinc-100 truncate">
                          {c.title}
                        </span>
                        <span className="text-[11px] text-zinc-500 shrink-0">
                          {c.witnessName}
                        </span>
                      </div>
                      <p className="text-[12px] text-zinc-500 truncate mt-0.5">
                        {c.description}
                      </p>
                    </div>
                    {isSelected && (
                      <Check size={14} weight="bold" className="text-blue-400 shrink-0 mt-0.5" />
                    )}
                  </DropdownMenu.Item>
                );
              })}

              <DropdownMenu.Separator className="my-1 h-px bg-[#222229]" />

              <DropdownMenu.Item
                onSelect={onSelectCustomTranscript}
                className="flex items-center gap-2 rounded-[5px] px-2.5 py-2 text-[12.5px] font-medium text-zinc-200 hover:bg-[#17171D] focus:bg-[#17171D] cursor-pointer outline-none"
              >
                <FilePlus size={14} weight="regular" className="text-zinc-400" />
                <span>Paste or upload custom transcripts</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        {elapsedLabel && (
          <span className="hidden xl:inline text-[12px] text-zinc-500 font-mono shrink-0">
            {elapsedLabel}
          </span>
        )}
      </div>

      {/* Right: Quiet monochrome toolbar + 1 restrained primary button */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenTranscriptInput}
          className="btn-tactile h-7 px-2.5 rounded-[5px] text-[12.5px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#16161B] flex items-center gap-1.5"
        >
          <UploadSimple size={14} />
          <span className="hidden sm:inline">Transcripts</span>
        </button>

        <button
          type="button"
          onClick={onOpenAuditLog}
          disabled={!hasReport}
          className="btn-tactile h-7 px-2.5 rounded-[5px] text-[12.5px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#16161B] disabled:opacity-40 flex items-center gap-1.5"
        >
          <ShieldCheck size={14} />
          <span className="hidden md:inline">Audit</span>
          {overrideCount > 0 && (
            <span className="font-mono text-[11px] tabular-nums text-zinc-300 bg-[#1B1B22] border border-[#2A2A34] px-1.5 rounded-[4px]">
              {overrideCount}
            </span>
          )}
        </button>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-tactile h-7 px-2.5 rounded-[5px] text-[12.5px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-[#16161B] flex items-center gap-1.5"
            >
              <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', engine.dot)} />
              <span className="hidden lg:inline">{engine.label}</span>
              <SlidersHorizontal size={13} className="text-zinc-500" />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="z-50 max-w-[240px] rounded-[6px] bg-[#141418] border border-[#282830] px-2.5 py-1.5 text-[12px] text-zinc-300 shadow-lg"
            >
              <p className="font-medium text-zinc-100">{engine.label}</p>
              <p className="text-zinc-400 mt-0.5">{engine.detail}</p>
              {modelUsed && (
                <p className="font-mono text-[11px] text-zinc-500 mt-1">{modelUsed}</p>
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
              className="btn-tactile h-7 w-7 rounded-[5px] text-zinc-400 hover:text-zinc-100 hover:bg-[#16161B] disabled:opacity-40 flex items-center justify-center"
            >
              <ArrowClockwise size={14} className={cn(isAnalyzing && 'animate-spin text-blue-400')} />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="z-50 rounded-[5px] bg-[#141418] border border-[#282830] px-2 py-1 text-[11.5px] text-zinc-200"
            >
              Re-run analysis
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <span className="h-3.5 w-px bg-[#222229] mx-1 shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenExportBrief}
          disabled={!hasReport}
          className="btn-tactile h-7 px-3 rounded-[5px] bg-[#2563EB] hover:bg-[#3B82F6] text-zinc-50 disabled:opacity-40 text-[12.5px] font-medium flex items-center gap-1.5"
        >
          <Export size={13} weight="bold" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
