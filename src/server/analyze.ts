import type {
  AnalysisReport,
  AnalyzeRequest,
  LlmProviderPreference,
  ParsedTranscript,
} from '@/engine/types';
import { parseTranscript } from '@/engine/parser';
import { runVerificationPipeline } from '@/engine/pipeline';
import { extractLocalHeuristicCandidates } from '@/engine/localFallback';
import { findReplayFixture } from '@/server/replayFixtures';
import { extractWithLlm } from '@/server/llmExtractor';

export type AnalysisMode = AnalyzeRequest['mode'];

export interface RunAnalysisParams {
  transcript1: string;
  transcript2: string;
  mode: AnalysisMode;
  provider: LlmProviderPreference;
  enableDefenseReconciler: boolean;
  model?: string;
  /** Already-resolved keys (request header, else environment). */
  openAiKey?: string;
  anthropicKey?: string;
  /** Pass pre-parsed transcripts to reuse them; otherwise they are parsed here. */
  parsedTranscript1?: ParsedTranscript;
  parsedTranscript2?: ParsedTranscript;
  startedAtMs?: number;
  /** Aborts the model calls of a live run (the route passes `request.signal`). */
  signal?: AbortSignal;
}

/**
 * The analysis behind POST /api/analyze, shared with the evaluation harness so
 * both run exactly the same mode resolution and pipeline options.
 *
 * Mode resolution:
 * 1. Explicit 'local' -> deterministic local heuristic extraction
 * 2. Explicit 'replay' -> recorded model run for a built-in example (or fallback to local heuristic)
 * 3. Explicit 'live' -> requires an API key for the requested provider
 * 4. 'auto' -> live LLM if API key available; else replay fixture if matched; else local heuristic
 *
 * Throws LlmExtractorError for provider failures; the route maps those to HTTP codes.
 * If `signal` fires during a live run, rejects with the provider SDK's abort error instead.
 */
export async function runAnalysis(params: RunAnalysisParams): Promise<AnalysisReport> {
  const {
    transcript1,
    transcript2,
    mode,
    provider,
    enableDefenseReconciler,
    model,
    openAiKey,
    anthropicKey,
  } = params;
  const startedAtMs = params.startedAtMs ?? Date.now();

  const hasOpenAi = Boolean(openAiKey);
  const hasAnthropic = Boolean(anthropicKey);
  const hasAnyLiveKey =
    provider === 'openai'
      ? hasOpenAi
      : provider === 'anthropic'
        ? hasAnthropic
        : hasOpenAi || hasAnthropic;

  // Stage 1: Deterministic transcript parsing (zero LLM)
  const parsedTranscript1 = params.parsedTranscript1 ?? parseTranscript(transcript1, 'Deposition 1');
  const parsedTranscript2 = params.parsedTranscript2 ?? parseTranscript(transcript2, 'Deposition 2');

  const runLocal = (): AnalysisReport =>
    runVerificationPipeline({
      transcript1,
      transcript2,
      parsedTranscript1,
      parsedTranscript2,
      candidates: extractLocalHeuristicCandidates(parsedTranscript1, parsedTranscript2),
      executionMode: 'local_heuristic',
      providerUsed: 'local',
      modelUsed: null,
      defenseReconcilerUsed: false,
      startedAtMs,
    });

  // A built-in example replays its recorded model run (src/server/recordedExamples.ts),
  // opposing-counsel review included, so it scores exactly as that live run did.
  const runReplayOrLocal = (): AnalysisReport => {
    const replay = findReplayFixture(transcript1, transcript2);
    if (!replay) return runLocal();
    const rebuttals = enableDefenseReconciler ? replay.rebuttals : [];
    return runVerificationPipeline({
      transcript1,
      transcript2,
      parsedTranscript1,
      parsedTranscript2,
      candidates: replay.candidates,
      defenseRebuttals: rebuttals,
      executionMode: 'deterministic_replay',
      providerUsed: 'replay',
      modelUsed: replay.modelUsed,
      defenseReconcilerUsed: rebuttals.length > 0,
      startedAtMs,
    });
  };

  if (mode === 'local') {
    return runLocal();
  }

  if (mode === 'replay') {
    return runReplayOrLocal();
  }

  if (mode === 'live' || (mode === 'auto' && hasAnyLiveKey)) {
    const llmResult = await extractWithLlm({
      transcript1: parsedTranscript1,
      transcript2: parsedTranscript2,
      provider,
      openAiApiKey: openAiKey,
      anthropicApiKey: anthropicKey,
      model,
      enableDefenseReconciler,
      signal: params.signal,
    });

    const executionMode =
      llmResult.providerUsed === 'openai' ? 'live_openai' : 'live_claude';

    return runVerificationPipeline({
      transcript1,
      transcript2,
      parsedTranscript1,
      parsedTranscript2,
      candidates: llmResult.candidates,
      defenseRebuttals: llmResult.rebuttals,
      executionMode,
      providerUsed: llmResult.providerUsed,
      modelUsed: llmResult.modelUsed,
      defenseReconcilerUsed: llmResult.defenseReconcilerUsed,
      startedAtMs,
    });
  }

  // 'auto' without a key for the requested provider -> the recorded run if this is a built-in example, else local heuristic
  return runReplayOrLocal();
}
