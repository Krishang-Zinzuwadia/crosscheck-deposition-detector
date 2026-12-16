'use client';

import { CaretRight } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import { TYPE_LABEL, plainReason } from '@/lib/format';
import type { DismissedItem } from '@/lib/review';
import { Button, TextButton } from '@/components/ui';

interface DismissedListProps {
  items: DismissedItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedId: string | null;
  onRestore: (item: DismissedItem) => void;
  onShowInTranscript: (findingId: string) => void;
}

/**
 * Apparent contradictions that were checked and dismissed, by CrossCheck or
 * by the reviewer. Collapsed by default so they stay out of the way, but every
 * one keeps its reason and can be restored.
 */
export function DismissedList({
  items,
  open,
  onOpenChange,
  selectedId,
  onRestore,
  onShowInTranscript,
}: DismissedListProps) {
  if (items.length === 0) return null;

  return (
    <details
      id="dismissed"
      className="group mt-10 border-t border-rule-strong pt-1"
      open={open}
      onToggle={(e) => onOpenChange(e.currentTarget.open)}
    >
      <summary className="flex items-center gap-2 rounded-[3px] py-3 text-ink hover:text-ink-2">
        <CaretRight
          size={14}
          weight="bold"
          aria-hidden="true"
          className="shrink-0 text-muted transition-transform group-open:rotate-90"
        />
        <span className="text-[18px] font-semibold">Checked and dismissed ({items.length})</span>
      </summary>

      <p className="max-w-[62ch] text-[15px] leading-relaxed text-ink-2">
        These looked like changes in the testimony but are not contradictions, or you dismissed
        them. Each keeps its reason so the call can be checked. Restore one to put it back in the
        list above.
      </p>

      <ul className="-mx-5 mt-4 divide-y divide-rule border-y border-rule sm:-mx-8">
        {items.map(({ finding, dismissedBy }) => (
          <li
            key={finding.id}
            id={`dismissed-${finding.id}`}
            className={cn(
              'relative scroll-mt-20 px-5 py-4 sm:px-8 lg:scroll-mt-4',
              selectedId === finding.id &&
                'bg-lift before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent',
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="font-serif text-[18px] font-semibold leading-snug text-ink">
                  {finding.topic}
                </p>
                <p className="mt-1 text-[15px] leading-relaxed text-ink-2">
                  {dismissedBy === 'reviewer'
                    ? `You dismissed this. CrossCheck had rated it a ${TYPE_LABEL[finding.finalType].toLowerCase()} with confidence ${finding.confidence.finalScore}.`
                    : plainReason(finding.classification.reason)}
                </p>
              </div>
              <Button variant="secondary" onClick={() => onRestore({ finding, dismissedBy })}>
                Restore
              </Button>
            </div>

            <dl className="mt-3 grid gap-x-4 gap-y-1.5 sm:grid-cols-[auto_1fr]">
              <dt className="pt-0.5 text-[14px] text-muted">Earlier</dt>
              <dd className="font-serif text-[16px] leading-relaxed text-ink">
                “{finding.t1Grounding.verifiedQuote}”
              </dd>
              <dt className="pt-0.5 text-[14px] text-muted">Later</dt>
              <dd className="font-serif text-[16px] leading-relaxed text-ink">
                “{finding.t2Grounding.verifiedQuote}”
              </dd>
            </dl>

            <TextButton className="mt-2 text-[15px]" onClick={() => onShowInTranscript(finding.id)}>
              Show in transcript
            </TextButton>
          </li>
        ))}
      </ul>
    </details>
  );
}
