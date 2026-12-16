'use client';

import { useEffect, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from '@phosphor-icons/react';
import type { HealthResponse } from '@/engine/types';
import type { SessionKeys } from '@/lib/format';
import { Button } from '@/components/ui';

interface ApiKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  keys: SessionKeys;
  health: HealthResponse | null;
  onSave: (keys: SessionKeys) => void;
}

/**
 * Lets someone without a .env.local file paste a key for this tab only.
 * Keys live in memory, go out as request headers with each comparison,
 * and are gone when the tab is closed or reloaded.
 */
export function ApiKeyDialog({ open, onOpenChange, keys, health, onSave }: ApiKeyDialogProps) {
  const [anthropicKey, setAnthropicKey] = useState(keys.anthropicKey);
  const [openAiKey, setOpenAiKey] = useState(keys.openAiKey);

  useEffect(() => {
    if (open) {
      setAnthropicKey(keys.anthropicKey);
      setOpenAiKey(keys.openAiKey);
    }
  }, [open, keys]);

  const serverNote = health?.hasAnthropicKey
    ? 'CrossCheck already has an Anthropic key set up, so this is optional. A key entered here is used instead.'
    : health?.hasOpenAiKey
      ? 'CrossCheck already has an OpenAI key set up, so this is optional. A key entered here is used instead.'
      : 'CrossCheck has no AI key set up, so without one it can only run a basic offline check.';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ anthropicKey: anthropicKey.trim(), openAiKey: openAiKey.trim() });
    onOpenChange(false);
  };

  const hasAny = keys.anthropicKey || keys.openAiKey;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 print:hidden" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-[6px] border border-rule-strong bg-raised p-6 focus:outline-none print:hidden">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="font-serif text-[24px] font-semibold text-ink">
              Use your own API key
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="-mr-2 -mt-1 rounded-[5px] p-2 text-muted hover:bg-hover hover:text-ink"
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-[16px] leading-relaxed text-ink-2">
            A full analysis needs an Anthropic (Claude) or OpenAI key. {serverNote}
          </Dialog.Description>

          <form onSubmit={submit} className="mt-5 space-y-4">
            <KeyField
              id="anthropic-key"
              label="Anthropic API key"
              hint="Used first if both are entered."
              value={anthropicKey}
              onChange={setAnthropicKey}
              placeholder="sk-ant-…"
            />
            <KeyField
              id="openai-key"
              label="OpenAI API key"
              value={openAiKey}
              onChange={setOpenAiKey}
              placeholder="sk-…"
            />

            <p className="border-l-2 border-rule-strong pl-3.5 text-[15px] leading-relaxed text-ink-2">
              Keys stay in this browser tab and are sent only with your comparisons. They are never
              saved, and closing or reloading the tab forgets them.
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {hasAny ? (
                <Button
                  variant="quiet"
                  onClick={() => {
                    onSave({ anthropicKey: '', openAiKey: '' });
                    onOpenChange(false);
                  }}
                >
                  Forget keys
                </Button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <Dialog.Close asChild>
                  <Button variant="secondary">Cancel</Button>
                </Dialog.Close>
                <Button type="submit" variant="primary" className="h-9 px-4 text-[15px]">
                  Use for this session
                </Button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function KeyField({
  id,
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-[15px] font-semibold text-ink">
        {label}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5 block h-10 w-full rounded-[4px] border border-rule-strong bg-sheet px-3 text-[15px] text-ink placeholder:text-muted focus:border-accent focus-visible:outline-none"
      />
    </div>
  );
}
