import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { APIUserAbortError } from '@anthropic-ai/sdk';
import { APIUserAbortError as OpenAIUserAbortError } from 'openai';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { parseTranscript } from '@/engine/parser';
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_OPENAI_MODEL,
  DEFENSE_RECONCILER_JSON_SCHEMA,
  EXTRACTION_JSON_SCHEMA,
  LlmExtractorError,
  extractWithLlm,
  type ExtractWithLlmParams,
} from '@/server/llmExtractor';

// Both SDK clients are replaced with fakes that record what they are asked to
// send. Nothing here opens a network connection. The SDKs' own error classes
// are kept, so the abort errors below are the ones the real clients throw.
const mocks = vi.hoisted(() => ({
  anthropicStream: vi.fn(),
  anthropicClientOptions: [] as unknown[],
  openAiCreate: vi.fn(),
  openAiClientOptions: [] as unknown[],
}));

vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  class FakeAnthropic {
    beta = { messages: { stream: mocks.anthropicStream } };
    constructor(options: unknown) {
      mocks.anthropicClientOptions.push(options);
    }
  }
  return { ...actual, default: FakeAnthropic };
});

vi.mock('openai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('openai')>();
  class FakeOpenAI {
    chat = { completions: { create: mocks.openAiCreate } };
    constructor(options: unknown) {
      mocks.openAiClientOptions.push(options);
    }
  }
  return { ...actual, default: FakeOpenAI };
});

const TRANSCRIPT_1 = [
  'Deposition of Sam Reed, March 3, 2024',
  'Q: Where were you that evening?',
  'A: I was home all night.',
].join('\n');
const TRANSCRIPT_2 = [
  'Deposition of Sam Reed, August 9, 2024',
  'Q: Did you go anywhere that evening?',
  'A: I stepped out around 7.',
].join('\n');

/** A candidate as the model returns it: "" rather than null for empty optional fields. */
const MODEL_CANDIDATE = {
  id: 'c1',
  topic: 'Whether he left the house',
  t1TurnId: '',
  t2TurnId: '',
  t1Quote: 'I was home all night.',
  t2Quote: 'I stepped out around 7.',
  t1ContextQuestion: 'Where were you that evening?',
  t2ContextQuestion: '',
  candidateType: 'DIRECT',
  contradictionMechanism: 'EXPLICIT_NEGATION',
  inferenceChain: {
    premise1: 'He was home all night.',
    premise2: 'He went out around 7.',
    bridgingAssumption: '',
    conflictConclusion: 'He cannot have been home all night and out at 7.',
  },
  subjectEntity: 'The evening in question',
  legalSignificance: 'Undercuts the alibi.',
  impeachmentScript: { commit: 'You went out at 7?', credit: 'You were under oath in March?', confront: 'Read: "I was home all night."' },
};

const MODEL_REBUTTAL = {
  candidateId: 'c1',
  reconcilable: false,
  reconciliationBasis: 'GENUINELY_IRRECONCILABLE',
  defenseArgument: 'No honest reading makes both true.',
  counterImpeachmentTip: 'Press the point.',
};

function claudeMessage(text: string, stopReason: string) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: DEFAULT_ANTHROPIC_MODEL,
    content: text ? [{ type: 'text', text, citations: null }] : [],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  };
}

/** What `client.beta.messages.stream()` returns, reduced to the one method the extractor uses. */
function claudeStreamResolving(message: ReturnType<typeof claudeMessage>) {
  return { finalMessage: () => Promise.resolve(message) };
}

function openAiCompletion(content: string) {
  return {
    id: 'chatcmpl_test',
    object: 'chat.completion',
    model: DEFAULT_OPENAI_MODEL,
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content, refusal: null } }],
  };
}

/**
 * Behaves like an SDK request in flight: settles only when the signal it was
 * given aborts, then rejects with the SDK's abort error. Fails at once if no
 * signal reached the call, which is the bug these tests guard against.
 */
function rejectWhenAborted(options: { signal?: AbortSignal } | undefined, makeError: () => Error): Promise<never> {
  const signal = options?.signal;
  if (!signal) return Promise.reject(new Error('No AbortSignal reached the SDK call.'));
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(makeError());
      return;
    }
    signal.addEventListener('abort', () => reject(makeError()), { once: true });
  });
}

function baseParams(overrides: Partial<ExtractWithLlmParams> = {}): ExtractWithLlmParams {
  return {
    transcript1: parseTranscript(TRANSCRIPT_1, 'Deposition 1'),
    transcript2: parseTranscript(TRANSCRIPT_2, 'Deposition 2'),
    provider: 'anthropic',
    anthropicApiKey: 'test-anthropic-key',
    ...overrides,
  };
}

let consoleError: MockInstance;
let consoleWarn: MockInstance;

beforeEach(() => {
  mocks.anthropicStream.mockReset();
  mocks.openAiCreate.mockReset();
  mocks.anthropicClientOptions.length = 0;
  mocks.openAiClientOptions.length = 0;
  // Keep the shell's model overrides out of the default-model assertions.
  vi.stubEnv('ANTHROPIC_MODEL', '');
  vi.stubEnv('OPENAI_MODEL', '');
  consoleError = vi.spyOn(console, 'error');
  consoleWarn = vi.spyOn(console, 'warn');
});

afterEach(() => {
  vi.unstubAllEnvs();
  consoleError.mockRestore();
  consoleWarn.mockRestore();
});

describe('Claude path (mocked Anthropic SDK, no network)', () => {
  it('builds the extraction and opposing-counsel requests: model, json_schema output, effort, server-side fallback, no temperature', async () => {
    mocks.anthropicStream
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')))
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ rebuttals: [MODEL_REBUTTAL] }), 'end_turn')));

    await extractWithLlm(baseParams());

    expect(mocks.anthropicClientOptions).toEqual([{ apiKey: 'test-anthropic-key', timeout: 5 * 60_000 }]);
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(2);

    const [extractionBody] = mocks.anthropicStream.mock.calls[0];
    // The exact key set: a new sampling or thinking parameter has to be added here on purpose.
    expect(Object.keys(extractionBody).sort()).toEqual(
      ['betas', 'fallbacks', 'max_tokens', 'messages', 'model', 'output_config', 'system'].sort(),
    );
    expect(extractionBody).not.toHaveProperty('temperature');
    expect(extractionBody).not.toHaveProperty('top_p');
    expect(extractionBody).not.toHaveProperty('top_k');
    expect(extractionBody.model).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(DEFAULT_ANTHROPIC_MODEL).toBe('claude-opus-5-5');
    expect(extractionBody.max_tokens).toBe(32_000);
    expect(extractionBody.output_config).toEqual({
      format: { type: 'json_schema', schema: EXTRACTION_JSON_SCHEMA },
      effort: 'high',
    });
    // The SDK sends `betas` as the anthropic-beta header; `fallbacks: 'default'` needs this beta.
    expect(extractionBody.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(extractionBody.fallbacks).toBe('default');
    expect(extractionBody.system).toContain('You compare two depositions');
    expect(extractionBody.messages).toHaveLength(1);
    expect(extractionBody.messages[0].role).toBe('user');
    expect(extractionBody.messages[0].content).toContain('=== DEPOSITION 1 ===');
    expect(extractionBody.messages[0].content).toContain('I stepped out around 7.');

    const [defenseBody] = mocks.anthropicStream.mock.calls[1];
    expect(defenseBody.model).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(defenseBody).not.toHaveProperty('temperature');
    expect(defenseBody.output_config).toEqual({
      format: { type: 'json_schema', schema: DEFENSE_RECONCILER_JSON_SCHEMA },
      effort: 'low',
    });
    expect(defenseBody.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(defenseBody.fallbacks).toBe('default');
    expect(defenseBody.system).toContain('You are opposing counsel');
    expect(defenseBody.messages[0].content).toContain('candidateId: c1');
  });

  it('leaves out effort and the fallback beta for a model outside the Claude 5 family', async () => {
    mocks.anthropicStream.mockReturnValueOnce(
      claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')),
    );

    await extractWithLlm(baseParams({ model: 'claude-haiku-4-5', enableDefenseReconciler: false }));

    const [body] = mocks.anthropicStream.mock.calls[0];
    expect(body.model).toBe('claude-haiku-4-5');
    expect(body.output_config).toEqual({ format: { type: 'json_schema', schema: EXTRACTION_JSON_SCHEMA } });
    expect(body).not.toHaveProperty('betas');
    expect(body).not.toHaveProperty('fallbacks');
    expect(body).not.toHaveProperty('temperature');
  });

  it('sends effort but no fallback beta to Haiku 5.5, which takes effort but has no server-side fallback', async () => {
    mocks.anthropicStream.mockReturnValueOnce(
      claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')),
    );

    await extractWithLlm(baseParams({ model: 'claude-haiku-5-5', enableDefenseReconciler: false }));

    const [body] = mocks.anthropicStream.mock.calls[0];
    expect(body.output_config).toEqual({ format: { type: 'json_schema', schema: EXTRACTION_JSON_SCHEMA }, effort: 'high' });
    expect(body).not.toHaveProperty('betas');
    expect(body).not.toHaveProperty('fallbacks');
  });

  it('reports the model that answered when a server-side fallback took over, and asks opposing counsel of the requested one', async () => {
    const answeredByFallback = { ...claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn'), model: 'claude-opus-4-8' };
    mocks.anthropicStream
      .mockReturnValueOnce(claudeStreamResolving(answeredByFallback))
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ rebuttals: [MODEL_REBUTTAL] }), 'end_turn')));

    const result = await extractWithLlm(baseParams());

    expect(result.modelUsed).toBe('claude-opus-4-8');
    expect(mocks.anthropicStream.mock.calls[1][0].model).toBe(DEFAULT_ANTHROPIC_MODEL);
  });

  it('returns validated candidates and rebuttals from a normal response', async () => {
    mocks.anthropicStream
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')))
      .mockReturnValueOnce(
        claudeStreamResolving(
          claudeMessage(JSON.stringify({ rebuttals: [MODEL_REBUTTAL, { ...MODEL_REBUTTAL, candidateId: 'not-a-candidate' }] }), 'end_turn'),
        ),
      );

    const result = await extractWithLlm(baseParams());

    expect(result.providerUsed).toBe('anthropic');
    expect(result.modelUsed).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      id: 'c1',
      t1Quote: 'I was home all night.',
      t2Quote: 'I stepped out around 7.',
      candidateType: 'DIRECT',
      // "" from the model becomes null
      t1TurnId: null,
      t2ContextQuestion: null,
      inferenceChain: { bridgingAssumption: null },
    });
    // Rebuttals for ids the extraction did not return are dropped.
    expect(result.rebuttals).toEqual([MODEL_REBUTTAL]);
    expect(result.defenseReconcilerUsed).toBe(true);
  });

  it('turns stop_reason "refusal" into REFUSED without trying the backup model', async () => {
    mocks.anthropicStream.mockReturnValue(claudeStreamResolving(claudeMessage('', 'refusal')));

    const error = await extractWithLlm(baseParams()).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(LlmExtractorError);
    expect(error).toMatchObject({ code: 'REFUSED', provider: 'anthropic' });
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(1);
  });

  it('turns stop_reason "max_tokens" into TRUNCATED instead of parsing the partial JSON', async () => {
    mocks.anthropicStream.mockReturnValue(
      claudeStreamResolving(claudeMessage('{"candidates": [{"id": "c1", "topic": "Whether he', 'max_tokens')),
    );

    const error = await extractWithLlm(baseParams()).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(LlmExtractorError);
    expect(error).toMatchObject({ code: 'TRUNCATED', provider: 'anthropic' });
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(1);
  });
});

describe('cancellation reaches the provider SDKs', () => {
  it('passes the AbortSignal to both Claude stream calls (extraction and opposing counsel)', async () => {
    const controller = new AbortController();
    mocks.anthropicStream
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')))
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ rebuttals: [MODEL_REBUTTAL] }), 'end_turn')));

    await extractWithLlm(baseParams({ signal: controller.signal }));

    expect(mocks.anthropicStream).toHaveBeenCalledTimes(2);
    expect(mocks.anthropicStream.mock.calls[0][1]).toEqual({ signal: controller.signal });
    expect(mocks.anthropicStream.mock.calls[0][1].signal).toBe(controller.signal);
    expect(mocks.anthropicStream.mock.calls[1][1].signal).toBe(controller.signal);
  });

  it('passes the AbortSignal to both OpenAI completion calls', async () => {
    const controller = new AbortController();
    mocks.openAiCreate
      .mockResolvedValueOnce(openAiCompletion(JSON.stringify({ candidates: [MODEL_CANDIDATE] })))
      .mockResolvedValueOnce(openAiCompletion(JSON.stringify({ rebuttals: [MODEL_REBUTTAL] })));

    const result = await extractWithLlm(
      baseParams({ provider: 'openai', anthropicApiKey: '', openAiApiKey: 'test-openai-key', signal: controller.signal }),
    );

    expect(result.providerUsed).toBe('openai');
    expect(mocks.openAiCreate).toHaveBeenCalledTimes(2);
    expect(mocks.openAiCreate.mock.calls[0][1].signal).toBe(controller.signal);
    expect(mocks.openAiCreate.mock.calls[1][1].signal).toBe(controller.signal);
  });

  it('a cancelled Claude extraction rejects with the SDK abort error, tries no other model and logs nothing', async () => {
    const controller = new AbortController();
    mocks.anthropicStream.mockImplementation((_body: unknown, options?: { signal?: AbortSignal }) => ({
      finalMessage: () => rejectWhenAborted(options, () => new APIUserAbortError()),
    }));

    const run = extractWithLlm(baseParams({ signal: controller.signal }));
    controller.abort();
    const error = await run.catch((err: unknown) => err);

    expect(error).toBeInstanceOf(APIUserAbortError);
    expect(error).not.toBeInstanceOf(LlmExtractorError);
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(1);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it('a cancel during the opposing-counsel pass ends the run instead of returning the extraction', async () => {
    const controller = new AbortController();
    mocks.anthropicStream
      .mockReturnValueOnce(claudeStreamResolving(claudeMessage(JSON.stringify({ candidates: [MODEL_CANDIDATE] }), 'end_turn')))
      .mockImplementationOnce((_body: unknown, options?: { signal?: AbortSignal }) => {
        controller.abort();
        return { finalMessage: () => rejectWhenAborted(options, () => new APIUserAbortError()) };
      });

    const error = await extractWithLlm(baseParams({ signal: controller.signal })).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(APIUserAbortError);
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(2);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('a cancelled OpenAI extraction rejects with the SDK abort error and tries no other model', async () => {
    const controller = new AbortController();
    mocks.openAiCreate.mockImplementation((_body: unknown, options?: { signal?: AbortSignal }) =>
      rejectWhenAborted(options, () => new OpenAIUserAbortError()),
    );

    const run = extractWithLlm(
      baseParams({ provider: 'openai', anthropicApiKey: '', openAiApiKey: 'test-openai-key', signal: controller.signal }),
    );
    controller.abort();
    const error = await run.catch((err: unknown) => err);

    expect(error).toBeInstanceOf(OpenAIUserAbortError);
    expect(error).not.toBeInstanceOf(LlmExtractorError);
    expect(mocks.openAiCreate).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/analyze when the browser cancels', () => {
  it('passes request.signal down to the SDK call and ends quietly with 499', async () => {
    const controller = new AbortController();
    let sdkCalled!: () => void;
    const sdkCalledPromise = new Promise<void>((resolve) => {
      sdkCalled = resolve;
    });
    mocks.anthropicStream.mockImplementation((_body: unknown, options?: { signal?: AbortSignal }) => {
      sdkCalled();
      return { finalMessage: () => rejectWhenAborted(options, () => new APIUserAbortError()) };
    });

    const request = new Request('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-anthropic-api-key': 'test-anthropic-key' },
      body: JSON.stringify({ transcript1: TRANSCRIPT_1, transcript2: TRANSCRIPT_2, mode: 'live', provider: 'anthropic' }),
      signal: controller.signal,
    });

    const pending = analyzePost(request);
    await sdkCalledPromise;
    controller.abort();
    const response = await pending;

    expect(response.status).toBe(499);
    expect(await response.text()).toBe('');
    expect(mocks.anthropicStream).toHaveBeenCalledTimes(1);
    expect(mocks.anthropicStream.mock.calls[0][1].signal).toBe(request.signal);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
