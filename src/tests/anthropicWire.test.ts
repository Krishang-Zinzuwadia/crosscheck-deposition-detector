import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APIUserAbortError } from '@anthropic-ai/sdk';
import { parseTranscript } from '@/engine/parser';
import { extractWithLlm, type ExtractWithLlmParams } from '@/server/llmExtractor';

// The real Anthropic SDK with `fetch` stubbed: shows what actually goes over the
// wire (headers and body), which a mocked client cannot. No network is used.

interface SentRequest {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  signal: AbortSignal | null | undefined;
}

const sent: SentRequest[] = [];

function sse(events: Array<Record<string, unknown> & { type: string }>): string {
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

function streamedMessage(text: string): Response {
  const body = sse([
    {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } },
    { type: 'message_stop' },
  ]);
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function record(input: RequestInfo | URL, init?: RequestInit): SentRequest {
  const request: SentRequest = {
    url: String(input instanceof Request ? input.url : input),
    headers: new Headers(init?.headers),
    body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    signal: init?.signal,
  };
  sent.push(request);
  return request;
}

const CANDIDATE = {
  id: 'c1',
  topic: 'Whether he left the house',
  t1TurnId: '',
  t2TurnId: '',
  t1Quote: 'I was home all night.',
  t2Quote: 'I stepped out around 7.',
  t1ContextQuestion: '',
  t2ContextQuestion: '',
  candidateType: 'DIRECT',
  contradictionMechanism: 'EXPLICIT_NEGATION',
  inferenceChain: { premise1: 'Home.', premise2: 'Out.', bridgingAssumption: '', conflictConclusion: 'Both cannot be true.' },
  subjectEntity: 'The evening',
  legalSignificance: 'Alibi.',
  impeachmentScript: { commit: 'a', credit: 'b', confront: 'c' },
};

function params(signal?: AbortSignal): ExtractWithLlmParams {
  return {
    transcript1: parseTranscript('Q: Where were you that evening?\nA: I was home all night.', 'Deposition 1'),
    transcript2: parseTranscript('Q: Did you go anywhere that evening?\nA: I stepped out around 7.', 'Deposition 2'),
    provider: 'anthropic',
    anthropicApiKey: 'test-anthropic-key',
    model: 'claude-opus-5-5',
    enableDefenseReconciler: false,
    signal,
  };
}

beforeEach(() => {
  sent.length = 0;
  // Point the client at a dummy host and keep the shell's settings out of the request.
  vi.stubEnv('ANTHROPIC_BASE_URL', 'http://anthropic.test');
  vi.stubEnv('ANTHROPIC_MODEL', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Claude request on the wire (real SDK, stubbed fetch)', () => {
  it('sends the fallback beta as a header and the structured-output request as the body', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      record(input, init);
      return streamedMessage(JSON.stringify({ candidates: [CANDIDATE] }));
    }));

    const result = await extractWithLlm(params());

    expect(result.candidates.map((c) => c.id)).toEqual(['c1']);
    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request.url).toContain('/v1/messages');
    expect(request.headers.get('anthropic-beta')).toBe('server-side-fallback-2026-07-01');
    expect(request.body).toMatchObject({
      model: 'claude-opus-5-5',
      stream: true,
      fallbacks: 'default',
      output_config: { format: { type: 'json_schema' }, effort: 'high' },
    });
    expect(request.body).not.toHaveProperty('betas');
    expect(request.body).not.toHaveProperty('temperature');
  });

  it('aborting the caller signal cancels the HTTP request, and the SDK does not retry it', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const { signal } = record(input, init);
      return new Promise<Response>((_, reject) => {
        const abort = () => reject(new DOMException('This operation was aborted', 'AbortError'));
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
      });
    }));

    const run = extractWithLlm(params(controller.signal));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    controller.abort();
    const error = await run.catch((err: unknown) => err);

    expect(error).toBeInstanceOf(APIUserAbortError);
    expect(sent[0].signal?.aborted).toBe(true);
    expect(sent).toHaveLength(1);
  });
});
