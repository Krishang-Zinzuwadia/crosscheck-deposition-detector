import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, type AnalysisReport } from '@/engine/types';
import { parseTranscript } from '@/engine/parser';
import { runVerificationPipeline } from '@/engine/pipeline';
import { extractLocalHeuristicCandidates } from '@/engine/localFallback';
import { findReplayFixture } from '@/server/replayFixtures';
import { extractWithLlm, LlmExtractorError } from '@/server/llmExtractor';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  const startedAtMs = Date.now();

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: 'Invalid JSON request payload.',
        code: 'INVALID_JSON',
      },
      { status: 400 }
    );
  }

  const parsedReq = AnalyzeRequestSchema.safeParse(rawBody);
  if (!parsedReq.success) {
    return NextResponse.json(
      {
        error: 'Request validation failed.',
        code: 'VALIDATION_ERROR',
        details: parsedReq.error.flatten(),
      },
      { status: 400 }
    );
  }

  const {
    transcript1,
    transcript2,
    mode,
    provider,
    enableDefenseReconciler,
    model,
  } = parsedReq.data;

  const headerOpenAiKey = request.headers.get('x-openai-api-key')?.trim() || undefined;
  const headerAnthropicKey = request.headers.get('x-anthropic-api-key')?.trim() || undefined;
  const openAiKey = headerOpenAiKey || process.env.OPENAI_API_KEY?.trim() || undefined;
  const anthropicKey = headerAnthropicKey || process.env.ANTHROPIC_API_KEY?.trim() || undefined;

  const hasOpenAi = Boolean(openAiKey);
  const hasAnthropic = Boolean(anthropicKey);
  const hasAnyLiveKey =
    provider === 'openai'
      ? hasOpenAi
      : provider === 'anthropic'
        ? hasAnthropic
        : hasOpenAi || hasAnthropic;

  // Stage 1: Deterministic transcript parsing (zero LLM)
  const parsedTranscript1 = parseTranscript(transcript1, 'Deposition 1');
  const parsedTranscript2 = parseTranscript(transcript2, 'Deposition 2');

  // Mode resolution:
  // 1. Explicit 'local' -> deterministic local heuristic extraction
  // 2. Explicit 'replay' -> matched benchmark fixture (or fallback to local heuristic)
  // 3. Explicit 'live' -> requires an API key for the requested provider
  // 4. 'auto' -> live LLM if API key available; else replay fixture if matched; else local heuristic
  try {
    if (mode === 'local') {
      const candidates = extractLocalHeuristicCandidates(parsedTranscript1, parsedTranscript2);
      const report: AnalysisReport = runVerificationPipeline({
        transcript1,
        transcript2,
        parsedTranscript1,
        parsedTranscript2,
        candidates,
        executionMode: 'local_heuristic',
        providerUsed: 'local',
        modelUsed: null,
        defenseReconcilerUsed: false,
        startedAtMs,
      });
      return NextResponse.json(report);
    }

    if (mode === 'replay') {
      const replay = findReplayFixture(transcript1, transcript2);
      if (replay) {
        const report: AnalysisReport = runVerificationPipeline({
          transcript1,
          transcript2,
          parsedTranscript1,
          parsedTranscript2,
          candidates: replay.candidates,
          executionMode: 'deterministic_replay',
          providerUsed: 'replay',
          modelUsed: 'deterministic-replay-v2',
          defenseReconcilerUsed: false,
          startedAtMs,
        });
        return NextResponse.json(report);
      }

      const candidates = extractLocalHeuristicCandidates(parsedTranscript1, parsedTranscript2);
      const report: AnalysisReport = runVerificationPipeline({
        transcript1,
        transcript2,
        parsedTranscript1,
        parsedTranscript2,
        candidates,
        executionMode: 'local_heuristic',
        providerUsed: 'local',
        modelUsed: null,
        defenseReconcilerUsed: false,
        startedAtMs,
      });
      return NextResponse.json(report);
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
      });

      const executionMode =
        llmResult.providerUsed === 'openai' ? 'live_openai' : 'live_claude';

      const report: AnalysisReport = runVerificationPipeline({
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
      return NextResponse.json(report);
    }

    // Auto mode with zero API keys configured -> deterministic replay if benchmark match, else local heuristic
    const replay = findReplayFixture(transcript1, transcript2);
    if (replay) {
      const report: AnalysisReport = runVerificationPipeline({
        transcript1,
        transcript2,
        parsedTranscript1,
        parsedTranscript2,
        candidates: replay.candidates,
        executionMode: 'deterministic_replay',
        providerUsed: 'replay',
        modelUsed: 'deterministic-replay-v2',
        defenseReconcilerUsed: false,
        startedAtMs,
      });
      return NextResponse.json(report);
    }

    const candidates = extractLocalHeuristicCandidates(parsedTranscript1, parsedTranscript2);
    const report: AnalysisReport = runVerificationPipeline({
      transcript1,
      transcript2,
      parsedTranscript1,
      parsedTranscript2,
      candidates,
      executionMode: 'local_heuristic',
      providerUsed: 'local',
      modelUsed: null,
      defenseReconcilerUsed: false,
      startedAtMs,
    });
    return NextResponse.json(report);
  } catch (error) {
    if (error instanceof LlmExtractorError) {
      const status =
        error.code === 'MISSING_API_KEY'
          ? 400
          : error.code === 'INVALID_API_KEY'
            ? 401
            : error.code === 'RATE_LIMITED'
              ? 429
              : 502;

      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status }
      );
    }

    const message = error instanceof Error ? error.message : 'Unexpected analysis error.';
    return NextResponse.json(
      {
        error: message,
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}
