'use client';

import { useEffect, useState } from 'react';
import { ArrowRight } from '@phosphor-icons/react';
import type { SampleCase } from '@/engine/types';
import type { DisplayError } from '@/lib/api';
import { exampleBlurb, exampleCaseName } from '@/lib/examples';
import { engineName, type PlannedEngine } from '@/lib/format';
import { sizeProblem } from '@/lib/limits';
import { useTranscriptPreview } from '@/lib/preview';
import { DepositionInput, type DepositionInputValue } from '@/components/DepositionInput';
import { Button, Spinner, TextButton } from '@/components/ui';

const MIN_CHARS = 20;

export interface RunningState {
  kind: 'compare' | 'example';
  exampleId?: string;
  startedAt: number;
}

interface StartScreenProps {
  examples: SampleCase[];
  earlier: DepositionInputValue;
  later: DepositionInputValue;
  onEarlierChange: (value: DepositionInputValue) => void;
  onLaterChange: (value: DepositionInputValue) => void;
  onSwap: () => void;
  engine: PlannedEngine;
  running: RunningState | null;
  error: DisplayError | null;
  onCompare: () => void;
  onCancel: () => void;
  onOpenExample: (example: SampleCase) => void;
  onOpenKeys: () => void;
}

export function StartScreen({
  examples,
  earlier,
  later,
  onEarlierChange,
  onLaterChange,
  onSwap,
  engine,
  running,
  error,
  onCompare,
  onCancel,
  onOpenExample,
  onOpenKeys,
}: StartScreenProps) {
  const earlierPreview = useTranscriptPreview(earlier.text);
  const laterPreview = useTranscriptPreview(later.text);
  const [uploads, setUploads] = useState(0);
  // Set when Compare was pressed but the depositions were not ready; the
  // message then follows the text until the problem is fixed.
  const [attempted, setAttempted] = useState(false);
  const isComparing = running?.kind === 'compare';

  const looksSwapped =
    !!earlierPreview.isoDate &&
    !!laterPreview.isoDate &&
    earlierPreview.isoDate > laterPreview.isoDate;

  const trackUpload = (uploading: boolean) => setUploads((n) => Math.max(0, n + (uploading ? 1 : -1)));

  const earlierEmpty = earlier.text.trim().length < MIN_CHARS;
  const laterEmpty = later.text.trim().length < MIN_CHARS;
  const notReady =
    earlierEmpty && laterEmpty
      ? 'Add both depositions first.'
      : earlierEmpty
        ? 'Add the earlier deposition first.'
        : laterEmpty
          ? 'Add the later deposition first.'
          : // Checked here, before anything is sent, so the server never has to refuse it.
            sizeProblem(earlier.text, later.text);
  const problem = attempted ? notReady : null;

  useEffect(() => {
    if (attempted && !notReady) setAttempted(false);
  }, [attempted, notReady]);

  const handleCompare = () => {
    if (notReady) {
      setAttempted(true);
      return;
    }
    setAttempted(false);
    onCompare();
  };

  return (
    <main className="mx-auto w-full max-w-[1180px] px-5 pb-20 pt-8 sm:px-8 lg:pt-10">
      <h1 className="font-serif text-[32px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[36px]">
        Compare two depositions
      </h1>
      <p className="mt-3 max-w-[720px] text-[17px] leading-relaxed text-ink-2">
        Paste or upload the same witness’s earlier and later testimony. CrossCheck lists each place
        the story changed, quotes both answers with page and line, and explains its reasoning. Or{' '}
        <TextButton
          onClick={() =>
            document.getElementById('examples')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        >
          try an example
        </TextButton>
        .
      </p>

      <div className="mt-8 grid gap-x-8 gap-y-8 lg:grid-cols-2">
        <DepositionInput
          id="earlier"
          label="Earlier deposition"
          description="The first time the witness testified."
          value={earlier}
          preview={earlierPreview}
          readOnly={!!running}
          onChange={onEarlierChange}
          onUploadingChange={trackUpload}
        />
        <DepositionInput
          id="later"
          label="Later deposition"
          description="The testimony you want to check against it."
          value={later}
          preview={laterPreview}
          readOnly={!!running}
          onChange={onLaterChange}
          onUploadingChange={trackUpload}
        />
      </div>

      {looksSwapped && !running && (
        <p className="mt-5 text-[15px] text-ink">
          The earlier deposition is dated {earlierPreview.depositionDate}, after the later one (
          {laterPreview.depositionDate}).{' '}
          <TextButton onClick={onSwap}>Swap them</TextButton>
        </p>
      )}

      {error && !running && (
        <div role="alert" className="mt-6 max-w-[760px] border-l-2 border-direct pl-4">
          <p className="text-[16px] font-semibold text-direct">The comparison did not run</p>
          <p className="mt-1 text-[16px] leading-relaxed text-ink">{error.message}</p>
          {(error.hint || error.keyRelated) && (
            <p className="mt-1 text-[15px] leading-relaxed text-ink-2">
              {error.hint}{' '}
              {error.keyRelated && <TextButton onClick={onOpenKeys}>Enter an API key</TextButton>}
            </p>
          )}
        </div>
      )}

      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button variant="primary" onClick={handleCompare} disabled={!!running || uploads > 0}>
          {isComparing && <Spinner className="h-4 w-4" />}
          {isComparing ? 'Comparing' : 'Compare depositions'}
        </Button>

        {isComparing ? (
          <RunningNote startedAt={running.startedAt} onCancel={onCancel} />
        ) : problem ? (
          <p className="max-w-[720px] text-[16px] font-medium leading-relaxed text-direct" role="status">
            {problem}
          </p>
        ) : (
          <EngineNote engine={engine} onOpenKeys={onOpenKeys} />
        )}
      </div>

      <section id="examples" className="mt-12 scroll-mt-20 border-t border-rule pt-7">
        <h2 className="font-serif text-[24px] font-semibold text-ink">Or try an example</h2>
        <p className="mt-1 max-w-[720px] text-[16px] text-ink-2">
          Sample depositions with a saved analysis. Each one opens instantly.
        </p>

        <ul className="mt-5 divide-y divide-rule border-y border-rule">
          {examples.map((example) => {
            const opening = running?.kind === 'example' && running.exampleId === example.id;
            return (
              <li key={example.id}>
                <button
                  type="button"
                  disabled={!!running}
                  onClick={() => onOpenExample(example)}
                  className="group grid w-full gap-x-8 gap-y-1 px-2 py-4 text-left transition-colors duration-150 hover:bg-hover disabled:cursor-not-allowed disabled:hover:bg-transparent sm:grid-cols-[minmax(210px,260px)_1fr_auto] sm:items-baseline"
                >
                  <span className="min-w-0">
                    <span className="block font-serif text-[18px] italic text-ink">
                      {exampleCaseName(example)}
                    </span>
                    <span className="block text-[15px] text-ink-2">{example.witnessName}</span>
                  </span>
                  <span className="text-[16px] leading-relaxed text-ink-2">{exampleBlurb(example)}</span>
                  <span className="mt-1 inline-flex items-center gap-1.5 text-[15px] font-medium text-ink-2 group-hover:text-ink sm:mt-0">
                    {opening ? (
                      <>
                        <Spinner className="h-3.5 w-3.5" /> Opening
                      </>
                    ) : (
                      <>
                        Open
                        <ArrowRight
                          size={15}
                          aria-hidden="true"
                          className="transition-transform group-hover:translate-x-0.5 group-disabled:translate-x-0"
                        />
                      </>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}

function EngineNote({ engine, onOpenKeys }: { engine: PlannedEngine; onOpenKeys: () => void }) {
  if (engine.kind === 'offline') {
    return (
      <p className="max-w-[640px] text-[15px] leading-relaxed text-ink-2">
        No AI key is set up, so this will run a basic offline check that catches only obvious
        contradictions. <TextButton onClick={onOpenKeys}>Enter an API key</TextButton>
      </p>
    );
  }
  return (
    <p className="max-w-[640px] text-[15px] leading-relaxed text-ink-2">
      Analysed with {engineName(engine.kind)}
      {engine.usesSessionKey ? ', using the key you entered' : ''}. Usually under a minute.
    </p>
  );
}

function RunningNote({ startedAt, onCancel }: { startedAt: number; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () => setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  return (
    <p className="text-[15px] leading-relaxed text-ink-2" role="status" aria-live="polite">
      {seconds < 75
        ? 'Reading both depositions. This usually takes under a minute.'
        : 'Still working. Long depositions can take a little longer.'}{' '}
      <TextButton onClick={onCancel}>Cancel</TextButton>
    </p>
  );
}
