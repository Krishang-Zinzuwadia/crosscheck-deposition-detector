'use client';

import type { ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { CaretDown, Copy, Printer } from '@phosphor-icons/react';
import { Button } from '@/components/ui';

export function AppHeader({ onHome, children }: { onHome: () => void; children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-rule bg-ground print:hidden">
      <div className="flex h-full items-center justify-between gap-4 px-5 sm:px-8">
        <button
          type="button"
          onClick={onHome}
          className="flex min-w-0 items-baseline gap-3 overflow-hidden rounded-[3px] text-left"
          aria-label="CrossCheck, start a comparison"
        >
          <span className="shrink-0 font-serif text-[22px] font-semibold tracking-[-0.01em] text-ink">
            CrossCheck
          </span>
          <span className="hidden truncate text-[15px] text-muted md:inline">
            Find where a witness’s testimony changed
          </span>
        </button>
        <nav aria-label="Actions" className="flex shrink-0 items-center gap-1.5">
          {children}
        </nav>
      </div>
    </header>
  );
}

export function ExportMenu({ onPrint, onCopy }: { onPrint: () => void; onCopy: () => void }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="secondary">
          Export
          <CaretDown size={13} weight="bold" aria-hidden="true" className="text-muted" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-[250px] rounded-[5px] border border-rule-strong bg-raised p-1 print:hidden"
        >
          <DropdownMenu.Item
            onSelect={onPrint}
            className="flex cursor-pointer items-center gap-3 rounded-[4px] px-3 py-2.5 text-[15px] text-ink outline-none data-[highlighted]:bg-hover"
          >
            <Printer size={18} aria-hidden="true" className="text-ink-2" />
            <span>
              Print or save as PDF
              <span className="block text-[14px] text-muted">A clean report with every finding</span>
            </span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={onCopy}
            className="flex cursor-pointer items-center gap-3 rounded-[4px] px-3 py-2.5 text-[15px] text-ink outline-none data-[highlighted]:bg-hover"
          >
            <Copy size={18} aria-hidden="true" className="text-ink-2" />
            <span>
              Copy as plain text
              <span className="block text-[14px] text-muted">For an email or a memo</span>
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
