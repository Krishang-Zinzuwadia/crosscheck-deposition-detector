'use client';

import type { MouseEvent } from 'react';
import { toast } from 'sonner';
import type { AnalyzedFinding, ContradictionType, QuoteGroundingResult } from '@/engine/types';
import { cn } from '@/lib/cn';
import {
  CROSS_EXAM_STEPS,
  STRENGTH_LABEL,
  TYPE_LABEL,
  TYPE_MEANING,
  bridgingAssumption,
  formatCitation,
  plainReason,
  rebuttalCopy,
} from '@/lib/format';
import { ConfidenceLedger } from '@/components/ConfidenceLedger';
import { Button, Disclosure, TextButton } from '@/components/ui';
import { TYPE_TEXT, TYPE_WASH } from '@/components/typeStyles';

interface FindingCardProps {
  finding: AnalyzedFinding;
  number: number;
  selected: boolean;
  earlierDate: string;
  laterDate: string;
  onSelect: () => void;
  onShowInTranscript: () => void;
  onDismiss: () => void;
}

/**
 * One finding. Sits in a list divided by hairlines; the selected one is
 * marked by a slightly lifted ground and a thin gold rule on its left edge.
 */
export function FindingCard({
  finding,
  number,
  selected,
  earlierDate,
  laterDate,
  onSelect,
  onShowInTranscript,
  onDismiss,
}: FindingCardProps) {
  const type = finding.finalType;
  const c = finding.confidence;
  const isRestored = type === 'FALSE_POSITIVE';
  const bridge = bridgingAssumption(finding);
  const rebuttal = finding.defenseRebuttal;
  const rebuttalText = rebuttal ? rebuttalCopy(rebuttal) : null;
  const titleId = `finding-${finding.id}-title`;

  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const copyOutline = async () => {
    const text = [
      `${finding.topic}`,
      `Earlier (${earlierDate}, ${formatCitation(finding.t1Grounding)}): “${finding.t1Grounding.verifiedQuote}”`,
      `Later (${laterDate}, ${formatCitation(finding.t2Grounding)}): “${finding.t2Grounding.verifiedQuote}”`,
      '',
      ...CROSS_EXAM_STEPS.map((s) => `${s.label}: ${finding.impeachmentScript[s.key]}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Cross-examination outline copied');
    } catch {
      toast('Could not copy. Select the text and copy it instead.');
    }
  };

  return (
    <article
      id={`finding-${finding.id}`}
      aria-labelledby={titleId}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={cn(
        'relative scroll-mt-20 px-5 pb-5 pt-6 transition-colors duration-150 sm:px-8 lg:scroll-mt-4',
        selected
          ? 'bg-lift before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent'
          : 'hover:bg-lift/60',
      )}
    >
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
          <p className={cn('text-[15px] font-semibold', TYPE_TEXT[type])} title={TYPE_MEANING[type]}>
            {TYPE_LABEL[type]}
            {isRestored && <span className="font-normal text-muted"> (restored for review)</span>}
          </p>
          <h3 id={titleId} className="mt-1 font-serif text-[21px] font-semibold leading-snug text-ink">
            <span className="tabular-nums text-ink-2">{number}.</span> {finding.topic}
          </h3>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[14px] text-muted">Confidence</p>
          <p className="font-serif text-[30px] font-semibold leading-[1.1] text-ink [font-variant-numeric:lining-nums_tabular-nums]">
            {c.finalScore}
          </p>
          <p className="text-[14px] text-ink-2">{STRENGTH_LABEL[c.impeachmentStrength]}</p>
        </div>
      </div>

      <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        <Quote heading="Earlier deposition" date={earlierDate} grounding={finding.t1Grounding} type={type} />
        <Quote heading="Later deposition" date={laterDate} grounding={finding.t2Grounding} type={type} />
      </div>

      <div className="mt-5 max-w-[68ch] space-y-1.5 text-[16px] leading-relaxed text-ink">
        <p>
          <span className="font-semibold">{isRestored ? 'Why CrossCheck dismissed it: ' : 'Why: '}</span>
          {plainReason(finding.classification.reason)}
        </p>
        {bridge && (
          <p className="text-ink-2">
            <span className="font-semibold text-ink">This depends on: </span>
            {bridge}
          </p>
        )}
      </div>

      <div className="mt-3">
        <Disclosure title="How this score was calculated">
          <ConfidenceLedger confidence={c} />
        </Disclosure>

        {!isRestored && (
          <Disclosure title="Suggested cross-examination">
            <ol className="max-w-[68ch] space-y-4">
              {CROSS_EXAM_STEPS.map((step) => (
                <li key={step.key}>
                  <p className="text-[15px] text-ink-2">
                    <span className="font-semibold text-ink">{step.label}.</span> {step.note}
                  </p>
                  <p className="mt-1 font-serif text-[16px] leading-relaxed text-ink">
                    {finding.impeachmentScript[step.key]}
                  </p>
                </li>
              ))}
            </ol>
            <TextButton className="mt-4 text-[15px]" onClick={stop(() => void copyOutline())}>
              Copy this outline
            </TextButton>
          </Disclosure>
        )}

        {!isRestored && rebuttal?.defenseArgument && rebuttalText && (
          <Disclosure title={rebuttalText.heading}>
            <div className="max-w-[68ch]">
              {rebuttalText.reconcilable ? (
                <p className="font-serif text-[16px] leading-relaxed text-ink">{rebuttal.defenseArgument}</p>
              ) : (
                <>
                  <p className="text-[16px] leading-relaxed text-ink">{rebuttalText.intro}</p>
                  <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
                    <span className="font-semibold text-ink">{rebuttalText.textLabel}: </span>
                    {rebuttal.defenseArgument}
                  </p>
                </>
              )}
              {rebuttal.counterImpeachmentTip && (
                <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
                  <span className="font-semibold text-ink">{rebuttalText.tipLabel}: </span>
                  {rebuttal.counterImpeachmentTip}
                </p>
              )}
            </div>
          </Disclosure>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={stop(onShowInTranscript)}>
          Show in transcript
        </Button>
        <Button variant="quiet" onClick={stop(onDismiss)}>
          Dismiss
        </Button>
      </div>
    </article>
  );
}

function Quote({
  heading,
  date,
  grounding,
  type,
}: {
  heading: string;
  date: string;
  grounding: QuoteGroundingResult;
  type: ContradictionType;
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="text-[14px] leading-snug">
        <span className="block font-semibold text-ink">{heading}</span>
        <span className="block text-ink-2">
          {date} · {formatCitation(grounding)}
        </span>
      </figcaption>
      <blockquote className="mt-2 font-serif text-[17px] leading-[1.65] text-ink">
        <span className={cn('quote-mark', TYPE_WASH[type])}>“{grounding.verifiedQuote}”</span>
      </blockquote>
    </figure>
  );
}
