'use client';

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowCounterClockwise,
  Check,
  CheckCircle,
  Cpu,
  Eye,
  EyeSlash,
  GearSix,
  Key,
  LockSimple,
  ShieldCheck,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { HealthResponse, LlmProviderPreference } from '@/engine/types';
import { cn } from '@/lib/cn';

export interface SessionSettings {
  provider: LlmProviderPreference;
  mode: 'auto' | 'live' | 'replay' | 'local';
  enableDefenseReconciler: boolean;
  openAiKey: string;
  anthropicKey: string;
  modelOverride: string;
}

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  health: HealthResponse | null;
  settings: SessionSettings;
  onSave: (next: SessionSettings) => void;
}

const MODE_OPTIONS: Array<{
  value: SessionSettings['mode'];
  title: string;
  subtitle: string;
}> = [
  {
    value: 'auto',
    title: 'Auto',
    subtitle: 'Live LLM when configured, seamless fallback to replay or local.',
  },
  {
    value: 'live',
    title: 'Live LLM',
    subtitle: 'Requires server or session OpenAI / Anthropic key for Stage 2.',
  },
  {
    value: 'replay',
    title: 'Deterministic Replay',
    subtitle: 'Curated benchmark fixtures verified live through Stage 3.',
  },
  {
    value: 'local',
    title: 'Local Heuristic',
    subtitle: '100% offline candidate extraction with full Stage 3 verification.',
  },
];

const PROVIDER_OPTIONS: Array<{
  value: LlmProviderPreference;
  label: string;
  caption: string;
}> = [
  { value: 'auto', label: 'Auto (OpenAI Primary)', caption: 'OpenAI first, Claude fallback' },
  { value: 'openai', label: 'OpenAI', caption: 'Force OpenAI SDK' },
  { value: 'anthropic', label: 'Anthropic Claude', caption: 'Force Anthropic SDK' },
];

export function SettingsModal({
  open,
  onOpenChange,
  health,
  settings,
  onSave,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<SessionSettings>(settings);
  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [showAnthropicKey, setShowAnthropicKey] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setShowOpenAiKey(false);
      setShowAnthropicKey(false);
    }
  }, [open, settings]);

  const handleSave = () => {
    const normalized: SessionSettings = {
      ...draft,
      openAiKey: draft.openAiKey.trim(),
      anthropicKey: draft.anthropicKey.trim(),
      modelOverride: draft.modelOverride.trim(),
    };
    onSave(normalized);
    onOpenChange(false);
    toast.success('Engine settings updated for this session.');
  };

  const handleResetDefaults = () => {
    setDraft({
      provider: 'auto',
      mode: 'auto',
      enableDefenseReconciler: true,
      openAiKey: '',
      anthropicKey: '',
      modelOverride: '',
    });
    toast.info('Reset settings draft to recommended defaults.');
  };

  const openAiConfigured = health?.hasOpenAiKey ?? false;
  const anthropicConfigured = health?.hasAnthropicKey ?? false;
  const hasSessionOpenAi = draft.openAiKey.trim().length > 0;
  const hasSessionAnthropic = draft.anthropicKey.trim().length > 0;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[95vw] max-w-[780px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#12100E] text-[#F2EFE9] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] focus:outline-none">
          {/* Champagne top specular accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#C9A45A]/50 to-transparent"
          />

          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#C9A45A]">
                  <GearSix size={13} weight="duotone" />
                  <span>Engine &amp; Provider Configuration</span>
                </span>
                {health?.engineVersion && (
                  <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] text-[#9BA4B5]">
                    v{health.engineVersion}
                  </span>
                )}
              </div>
              <Dialog.Title className="mt-1 font-serif text-[21px] font-medium tracking-[-0.015em] text-[#F2EFE9]">
                Provider Settings &amp; Pipeline Controls
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-[#9BA4B5]">
                Inspect server credentials, choose execution mode and LLM provider, or supply a
                memory-only session API key. Stage 3 confidence scoring remains 100% deterministic.
              </Dialog.Description>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close provider settings"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
              >
                <X size={15} weight="bold" />
              </button>
            </Dialog.Close>
          </div>

          {/* Scrollable Body */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 obsidian-scroll sm:px-6">
            {/* 1. Server Environment Key Status */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9BA4B5]">
                  Server Environment Credentials
                </h3>
                {health && (
                  <span className="font-mono text-[10.5px] text-[#7D879B]">
                    Server Default:{' '}
                    <span className="text-[#D8B56D]">{health.activeDefaultProvider}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {/* OpenAI Primary Status */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0A0E16] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#F2EFE9]">
                      OPENAI_API_KEY
                    </span>
                    <span className="rounded border border-[#C9A45A]/30 bg-[#C9A45A]/10 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#D8B56D]">
                      Primary
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 text-[12px]">
                    {openAiConfigured ? (
                      <>
                        <CheckCircle size={15} weight="duotone" className="text-[#34D399]" />
                        <span className="font-medium text-[#6EE7B7]">Configured on Server</span>
                      </>
                    ) : hasSessionOpenAi ? (
                      <>
                        <Key size={15} weight="duotone" className="text-[#C9A45A]" />
                        <span className="font-medium text-[#D8B56D]">Using Session Key</span>
                      </>
                    ) : (
                      <>
                        <WarningCircle size={15} weight="duotone" className="text-[#667085]" />
                        <span className="text-[#8B95A9]">Not Set on Server</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[10.5px] text-[#667085]">
                    Default model: {health?.defaultOpenAiModel ?? 'gpt-4.1'}
                  </p>
                </div>

                {/* Anthropic Fallback Status */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0A0E16] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#F2EFE9]">
                      ANTHROPIC_API_KEY
                    </span>
                    <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#9BA4B5]">
                      Fallback
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 text-[12px]">
                    {anthropicConfigured ? (
                      <>
                        <CheckCircle size={15} weight="duotone" className="text-[#34D399]" />
                        <span className="font-medium text-[#6EE7B7]">Configured on Server</span>
                      </>
                    ) : hasSessionAnthropic ? (
                      <>
                        <Key size={15} weight="duotone" className="text-[#C9A45A]" />
                        <span className="font-medium text-[#D8B56D]">Using Session Key</span>
                      </>
                    ) : (
                      <>
                        <WarningCircle size={15} weight="duotone" className="text-[#667085]" />
                        <span className="text-[#8B95A9]">Not Set on Server</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[10.5px] text-[#667085]">
                    Default model: {health?.defaultAnthropicModel ?? 'claude-sonnet-4-20250514'}
                  </p>
                </div>
              </div>
            </section>

            {/* 2. Execution Mode */}
            <section className="space-y-2.5">
              <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9BA4B5]">
                Execution Mode
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {MODE_OPTIONS.map((option) => {
                  const selected = draft.mode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, mode: option.value }))}
                      className={cn(
                        'flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition-all',
                        selected
                          ? 'border-[#C9A45A]/55 bg-[#C9A45A]/[0.10] shadow-[inset_0_1px_0_rgba(214,178,110,0.2)]'
                          : 'border-white/[0.08] bg-[#0A0E16] hover:border-white/[0.16] hover:bg-[#101522]',
                      )}
                    >
                      <div className="min-w-0">
                        <p
                          className={cn(
                            'text-[13px] font-semibold',
                            selected ? 'text-[#F3D79B]' : 'text-[#F2EFE9]',
                          )}
                        >
                          {option.title}
                        </p>
                        <p className="mt-0.5 text-[11.5px] leading-snug text-[#8B95A9]">
                          {option.subtitle}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                          selected
                            ? 'border-[#C9A45A] bg-[#C9A45A] text-[#0C0A08]'
                            : 'border-white/[0.2] bg-transparent',
                        )}
                      >
                        {selected && <Check size={10} weight="bold" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Provider Preference */}
            <section className="space-y-2.5">
              <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9BA4B5]">
                LLM Provider Preference
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {PROVIDER_OPTIONS.map((opt) => {
                  const selected = draft.provider === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, provider: opt.value }))}
                      className={cn(
                        'rounded-xl border px-3 py-2.5 text-left transition-all',
                        selected
                          ? 'border-[#C9A45A]/55 bg-[#C9A45A]/[0.10]'
                          : 'border-white/[0.08] bg-[#0A0E16] hover:border-white/[0.16] hover:bg-[#101522]',
                      )}
                    >
                      <p
                        className={cn(
                          'text-[12.5px] font-semibold',
                          selected ? 'text-[#F3D79B]' : 'text-[#F2EFE9]',
                        )}
                      >
                        {opt.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#7D879B]">{opt.caption}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 4. Adversarial Defense Counsel Reconciler Toggle */}
            <section className="rounded-xl border border-white/[0.08] bg-[#0A0E16] p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={16} weight="duotone" className="text-[#34D399]" />
                    <h3 className="text-[13.5px] font-semibold text-[#F2EFE9]">
                      Adversarial Defense Counsel Reconciler
                    </h3>
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[#9BA4B5]">
                    Stress-tests every contradiction from opposing counsel&rsquo;s perspective to
                    surface innocent explanations, scope shifts, and counter-impeachment tips.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enableDefenseReconciler}
                  aria-label="Toggle Adversarial Defense Counsel Reconciler"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      enableDefenseReconciler: !prev.enableDefenseReconciler,
                    }))
                  }
                  className={cn(
                    'relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                    draft.enableDefenseReconciler
                      ? 'border-[#34D399]/60 bg-[#10B981]/35'
                      : 'border-white/[0.14] bg-[#1B1714]',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-4 w-4 rounded-full transition-transform',
                      draft.enableDefenseReconciler
                        ? 'translate-x-5 bg-[#34D399]'
                        : 'translate-x-1 bg-[#667085]',
                    )}
                  />
                </button>
              </div>
            </section>

            {/* 5. Session-Only API Keys & Model Override */}
            <section className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0A0E16] p-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-[#C9A45A]/25 bg-[#C9A45A]/[0.07] px-3 py-2.5">
                <LockSimple size={15} weight="duotone" className="mt-0.5 shrink-0 text-[#C9A45A]" />
                <p className="text-[11.5px] leading-relaxed text-[#CBD5E1]">
                  <strong className="text-[#F3D79B]">Session-only memory guarantee:</strong> Keys
                  pasted below stay strictly in React memory, are sent only to your local{' '}
                  <code className="font-mono text-[#D8B56D]">/api/analyze</code> endpoint, and are
                  never written to <code className="font-mono text-[#D8B56D]">localStorage</code> or
                  disk.
                </p>
              </div>

              <form
                onSubmit={(e) => e.preventDefault()}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {/* OpenAI Session Key */}
                <div>
                  <label
                    htmlFor="session-openai-key"
                    className="block text-[12px] font-medium text-[#A8A29A]"
                  >
                    Session OpenAI API key
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="session-openai-key"
                      name="session-openai-key"
                      type={showOpenAiKey ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={draft.openAiKey}
                      onChange={(event) =>
                        setDraft((prev) => ({ ...prev, openAiKey: event.target.value }))
                      }
                      placeholder="sk-..."
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0C0A08] pl-3 pr-9 font-mono text-[12px] text-[#F2EFE9] placeholder:text-[#5E5850] focus:border-[#C9A45A]/55 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOpenAiKey((prev) => !prev)}
                      aria-label={showOpenAiKey ? 'Hide OpenAI key' : 'Show OpenAI key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7D879B] hover:text-[#F2EFE9]"
                    >
                      {showOpenAiKey ? <EyeSlash size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {/* Anthropic Session Key */}
                <div>
                  <label
                    htmlFor="session-anthropic-key"
                    className="block text-[12px] font-medium text-[#A8A29A]"
                  >
                    Session Anthropic API key
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="session-anthropic-key"
                      name="session-anthropic-key"
                      type={showAnthropicKey ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={draft.anthropicKey}
                      onChange={(event) =>
                        setDraft((prev) => ({ ...prev, anthropicKey: event.target.value }))
                      }
                      placeholder="sk-ant-..."
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#0C0A08] pl-3 pr-9 font-mono text-[12px] text-[#F2EFE9] placeholder:text-[#5E5850] focus:border-[#C9A45A]/55 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAnthropicKey((prev) => !prev)}
                      aria-label={showAnthropicKey ? 'Hide Anthropic key' : 'Show Anthropic key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7D879B] hover:text-[#F2EFE9]"
                    >
                      {showAnthropicKey ? <EyeSlash size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              </form>

              {/* Optional Model Override */}
              <div>
                <label
                  htmlFor="session-model-override"
                  className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#9BA4B5]"
                >
                  <Cpu size={13} weight="duotone" className="text-[#C9A45A]" />
                  <span>Optional Model Override</span>
                </label>
                <input
                  id="session-model-override"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.modelOverride}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, modelOverride: event.target.value }))
                  }
                  placeholder={`Leave blank for server default (${health?.defaultModel ?? 'gpt-4.1'})`}
                  className="mt-1.5 h-9 w-full rounded-lg border border-white/[0.09] bg-[#0C0A08] px-3 font-mono text-[12px] text-[#F2EFE9] placeholder:text-[#4F5A70] focus:border-[#C9A45A]/55 focus:outline-none"
                />
              </div>
            </section>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0A0D14] px-5 py-3.5 sm:px-6">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 text-[12px] font-medium text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-[#F2EFE9]"
            >
              <ArrowCounterClockwise size={14} weight="regular" />
              <span>Reset Defaults</span>
            </button>

            <div className="flex items-center gap-2.5">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-flex h-9 items-center rounded-lg border border-white/[0.09] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#CBD5E1] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
                >
                  Cancel
                </button>
              </Dialog.Close>

              <button
                type="button"
                onClick={handleSave}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C9A45A] px-4 text-[12.5px] font-semibold text-[#0C0A08] transition-colors',
                  'hover:bg-[#D8B56D] active:bg-[#C6A15D]',
                  'shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(214,178,110,0.55)]',
                )}
              >
                <Check size={14} weight="bold" className="text-[#0C0A08]" />
                <span>Save Engine Settings</span>
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
