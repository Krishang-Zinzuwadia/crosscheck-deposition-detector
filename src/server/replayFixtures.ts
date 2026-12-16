import { createHash } from 'node:crypto';
import {
  DefenseRebuttalSchema,
  LlmCandidateSchema,
  type DefenseRebuttal,
  type LlmCandidate,
} from '../engine/types';
import { RECORDED_EXAMPLES } from './recordedExamples';

/**
 * One real model run on a built-in example, as written by eval/record-examples.ts
 * into src/server/recordedExamples.ts: the extraction candidates and the
 * opposing-counsel review, unedited apart from candidate ids.
 */
export interface RecordedExample {
  caseId: string;
  provider: 'openai' | 'anthropic';
  model: string;
  /** ISO timestamp of the recording. */
  recordedAt: string;
  /** transcriptPairFingerprint() of the transcripts the model was given. */
  transcriptFingerprint: string;
  candidates: LlmCandidate[];
  rebuttals: DefenseRebuttal[];
}

export interface ReplayFixtureMatch {
  caseId: string;
  modelUsed: string;
  recordedAt: string;
  candidates: LlmCandidate[];
  rebuttals: DefenseRebuttal[];
}

function normalizeForFingerprint(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

/** SHA-256 of the two transcripts, ignoring line endings and trailing whitespace. */
export function transcriptPairFingerprint(transcript1: string, transcript2: string): string {
  return createHash('sha256')
    .update(
      `${normalizeForFingerprint(transcript1)}\n<<<CROSSCHECK_PAIR_BOUNDARY>>>\n${normalizeForFingerprint(transcript2)}`,
      'utf8',
    )
    .digest('hex');
}

const BY_FINGERPRINT = new Map<string, RecordedExample>(
  Object.values(RECORDED_EXAMPLES).map((example) => [example.transcriptFingerprint, example]),
);

/**
 * Finds the recorded model run for exactly these two transcripts. Any edit to
 * either transcript changes the fingerprint and returns `null`, so the caller
 * falls back to a live or offline analysis instead of replaying a recording
 * made for different text.
 */
export function findReplayFixture(transcript1: string, transcript2: string): ReplayFixtureMatch | null {
  const example = BY_FINGERPRINT.get(transcriptPairFingerprint(transcript1, transcript2));
  if (!example) return null;

  // Validated copies, so callers cannot mutate the recording.
  return {
    caseId: example.caseId,
    modelUsed: example.model,
    recordedAt: example.recordedAt,
    candidates: example.candidates.map((c) => LlmCandidateSchema.parse(structuredClone(c))),
    rebuttals: example.rebuttals.map((r) => DefenseRebuttalSchema.parse(structuredClone(r))),
  };
}
