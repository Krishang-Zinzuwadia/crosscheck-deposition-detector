import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, type AnalysisReport } from '@/engine/types';
import { parseTranscript } from '@/engine/parser';
import { LlmExtractorError } from '@/server/llmExtractor';
import { runAnalysis } from '@/server/analyze';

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

  // Stage 1: Deterministic transcript parsing (zero LLM)
  const parsedTranscript1 = parseTranscript(transcript1, 'Deposition 1');
  const parsedTranscript2 = parseTranscript(transcript2, 'Deposition 2');

  // Mode resolution (auto / live / replay / local) lives in runAnalysis, shared with the eval harness.
  try {
    const report: AnalysisReport = await runAnalysis({
      transcript1,
      transcript2,
      mode,
      provider,
      enableDefenseReconciler,
      model,
      openAiKey,
      anthropicKey,
      parsedTranscript1,
      parsedTranscript2,
      startedAtMs,
      // Fires when the browser cancels or goes away, which stops the model call (and its billing).
      signal: request.signal,
    });
    return NextResponse.json(report);
  } catch (error) {
    // Cancelled by the client: nobody is waiting for a body, and it is not a failure,
    // so end quietly (499, "client closed request") without an error payload.
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }

    if (error instanceof LlmExtractorError) {
      const statusByCode: Record<string, number> = {
        MISSING_API_KEY: 400,
        INVALID_API_KEY: 401,
        QUOTA_EXCEEDED: 402,
        TRUNCATED: 413,
        REFUSED: 422,
        RATE_LIMITED: 429,
      };
      const status = statusByCode[error.code] ?? 502;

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
