'use client';

import { useDeferredValue, useMemo } from 'react';
import { parseTranscript } from '@/engine/parser';
import { cleanWitnessName } from '@/lib/format';

export interface TranscriptPreview {
  witnessName: string | null;
  depositionDate: string | null;
  isoDate: string | null;
  words: number;
}

const EMPTY: TranscriptPreview = { witnessName: null, depositionDate: null, isoDate: null, words: 0 };

/**
 * What CrossCheck can read from a pasted transcript before comparing it:
 * the witness, the deposition date and its length. Runs the same parser the
 * server uses, on a deferred value so typing stays responsive.
 */
export function useTranscriptPreview(text: string): TranscriptPreview {
  const deferred = useDeferredValue(text);
  return useMemo(() => {
    const trimmed = deferred.trim();
    if (!trimmed) return EMPTY;
    const words = trimmed.split(/\s+/).length;
    try {
      const { metadata } = parseTranscript(deferred, 'Preview');
      return {
        witnessName: cleanWitnessName(metadata.witnessName),
        depositionDate: metadata.depositionDate,
        isoDate: metadata.isoDate,
        words,
      };
    } catch {
      return { ...EMPTY, words };
    }
  }, [deferred]);
}
