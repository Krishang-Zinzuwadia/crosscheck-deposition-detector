import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { ZodError } from 'zod';
import {
  DefenseReconcilerResponseSchema,
  LlmCandidateSchema,
  LlmExtractionResponseSchema,
  type DefenseRebuttal,
  type LlmCandidate,
  type LlmProviderPreference,
  type ParsedTranscript,
} from '../engine/types';

// The LLM's only job is to *find* candidate pairs and describe them. It never
// returns a confidence, score or probability: both schemas below forbid extra
// keys, and every number the lawyer sees is computed in src/engine/.

export type LlmProviderUsed = 'openai' | 'anthropic';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
const ANTHROPIC_BACKUP_MODEL = 'claude-sonnet-5-5';
const OPENAI_BACKUP_MODEL = 'gpt-4.1';

const MAX_OUTPUT_TOKENS = 32_000;
const REQUEST_TIMEOUT_MS = 5 * 60_000;

export interface LlmExtractionResult {
  candidates: LlmCandidate[];
  rebuttals: DefenseRebuttal[];
  providerUsed: LlmProviderUsed;
  modelUsed: string;
  defenseReconcilerUsed: boolean;
}

export type LlmExtractorErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMITED'
  | 'TRUNCATED'
  | 'REFUSED'
  | 'SCHEMA_VALIDATION'
  | 'PROVIDER_ERROR';

export class LlmExtractorError extends Error {
  constructor(
    message: string,
    public readonly code: LlmExtractorErrorCode,
    public readonly provider?: LlmProviderUsed,
  ) {
    super(message);
    this.name = 'LlmExtractorError';
  }
}

export interface ExtractWithLlmParams {
  transcript1: ParsedTranscript;
  transcript2: ParsedTranscript;
  provider: LlmProviderPreference;
  openAiApiKey?: string;
  anthropicApiKey?: string;
  model?: string;
  enableDefenseReconciler?: boolean;
  /**
   * Cancels the in-flight provider request when it fires (POST /api/analyze passes
   * `request.signal`, which aborts when the browser cancels). A cancelled run
   * rejects with the SDK's abort error, untranslated, and tries no other model.
   */
  signal?: AbortSignal;
}

// ----------------------------------------------------------------------------
// Output schemas. Optional values are empty strings rather than nulls so the
// same schema works for both providers' structured-output modes.
// ----------------------------------------------------------------------------

interface JsonSchemaObject {
  type: 'object';
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
  [key: string]: unknown;
}

const CONTRADICTION_TYPES = ['DIRECT', 'INFERENTIAL', 'FALSE_POSITIVE'] as const;

const CONTRADICTION_MECHANISMS = [
  'EXPLICIT_NEGATION',
  'MUTUALLY_EXCLUSIVE_STATE',
  'TEMPORAL_CONFLICT',
  'QUANTITATIVE_CONFLICT',
  'KNOWLEDGE_REVERSAL',
  'IMPLICIT_INFERENCE',
  'SCOPE_SHIFT_EQUIVOCATION',
  'OMISSION_CONTRADICTION',
  'APPROXIMATE_VARIANCE',
  'NON_EXCLUSIVE_ADDITION',
  'CONSISTENT_REPHRASING',
  'MEMORY_UNCERTAINTY_ONLY',
] as const;

const RECONCILIATION_BASES = [
  'IMPRECISE_APPROXIMATION',
  'NON_EXCLUSIVE_COMPATIBLE',
  'QUESTION_SCOPE_SHIFT',
  'MEMORY_FADE_ONLY',
  'GENUINELY_IRRECONCILABLE',
] as const;

const str = (description: string) => ({ type: 'string', description });

export const EXTRACTION_JSON_SCHEMA: JsonSchemaObject = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: str('Short unique id, e.g. "c1".'),
          topic: str('Plain-English label a lawyer would use, 3-8 words, e.g. "Whether he left the house".'),
          t1TurnId: str('turnId from Deposition 1 (e.g. "T1-Q4"), or "" if none.'),
          t2TurnId: str('turnId from Deposition 2, or "" if none.'),
          t1Quote: str('Exact words copied from a witness answer (A:) in Deposition 1. The shortest clause that carries the claim.'),
          t2Quote: str('Exact words copied from a witness answer (A:) in Deposition 2. The shortest clause that carries the claim.'),
          t1ContextQuestion: str('The question that was being answered in Deposition 1, or "".'),
          t2ContextQuestion: str('The question that was being answered in Deposition 2, or "".'),
          candidateType: { type: 'string', enum: [...CONTRADICTION_TYPES] },
          contradictionMechanism: { type: 'string', enum: [...CONTRADICTION_MECHANISMS] },
          inferenceChain: {
            type: 'object',
            properties: {
              premise1: str('What the witness asserted in Deposition 1, in one plain sentence.'),
              premise2: str('What the witness asserted in Deposition 2, in one plain sentence.'),
              bridgingAssumption: str('INFERENTIAL only: the single real-world fact that makes both impossible together. "" for DIRECT and FALSE_POSITIVE.'),
              conflictConclusion: str('One sentence: why they cannot both be true, or why they actually can (FALSE_POSITIVE).'),
            },
            required: ['premise1', 'premise2', 'bridgingAssumption', 'conflictConclusion'],
            additionalProperties: false,
          },
          subjectEntity: str('The person, place, event, amount or document at issue.'),
          legalSignificance: str('One or two sentences on why this matters for the case (or why to leave it alone).'),
          impeachmentScript: {
            type: 'object',
            properties: {
              commit: str('One leading question that locks the witness into the later answer.'),
              credit: str('One leading question that establishes the earlier deposition was under oath and accurate.'),
              confront: str('Read the earlier answer back verbatim and ask the witness to confirm it.'),
            },
            required: ['commit', 'credit', 'confront'],
            additionalProperties: false,
          },
        },
        required: [
          'id',
          'topic',
          't1TurnId',
          't2TurnId',
          't1Quote',
          't2Quote',
          't1ContextQuestion',
          't2ContextQuestion',
          'candidateType',
          'contradictionMechanism',
          'inferenceChain',
          'subjectEntity',
          'legalSignificance',
          'impeachmentScript',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['candidates'],
  additionalProperties: false,
};

export const DEFENSE_RECONCILER_JSON_SCHEMA: JsonSchemaObject = {
  type: 'object',
  properties: {
    rebuttals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          candidateId: str('The id of the pair being answered.'),
          reconcilable: { type: 'boolean' },
          reconciliationBasis: { type: 'string', enum: [...RECONCILIATION_BASES] },
          defenseArgument: str("Opposing counsel's best argument that both answers are true, in one or two sentences (or a candid concession)."),
          counterImpeachmentTip: str('One practical sentence for the examining lawyer: how to answer that argument, or advice to drop the point.'),
        },
        required: ['candidateId', 'reconcilable', 'reconciliationBasis', 'defenseArgument', 'counterImpeachmentTip'],
        additionalProperties: false,
      },
    },
  },
  required: ['rebuttals'],
  additionalProperties: false,
};

// ----------------------------------------------------------------------------
// Prompts
// ----------------------------------------------------------------------------

const EXTRACTION_SYSTEM_PROMPT = `You compare two depositions given by the same witness and list every place where the witness's account may have changed. A lawyer will use your list to prepare cross-examination, and software will check every quote you give against the transcript, so accuracy matters more than volume.

Label each pair with exactly one type:
- DIRECT: both answers are about the same fact and give opposite versions of it, in the same or plainly equivalent words, so a juror needs no outside knowledge to see the conflict. "I was home all night" vs "I stepped out around 7." "I paid cash" vs "I put it on my card."
- INFERENTIAL: the answers are about different facts, and they conflict only once you add one piece of everyday knowledge or a consequence of what was said. "I went to sleep at 10" vs "I was up until midnight watching the game." "I never learned to drive" vs "I moved the van to the back lot." Put that piece of knowledge in bridgingAssumption as one plain sentence. Test: if you would have to explain to the lawyer why the two answers conflict, it is INFERENTIAL, not DIRECT.
- FALSE_POSITIVE: something that looks like a change but a careful lawyer would not use: normal approximation ("around 8" vs "8:05", "about $2,000" vs "$1,940", "three weeks" vs "21 days"), the same fact said differently, extra detail that fits with the first answer, or uncertain memory without a reversal ("I think Tuesday" vs "I'm not sure which day"). Include these so they can be shown as checked and dismissed.

Work in two passes:
- Pass 1: go topic by topic and compare what the witness said about each one in both depositions.
- Pass 2: inferential conflicts usually sit in answers about different topics, so this pass is where most of them are found. Re-read every concrete detail in deposition 2 (a date, a time of day, a place, a direction, something the witness did, could do, owned, knew or habitually did) and ask whether everyday knowledge makes it impossible together with anything in deposition 1. Check especially: calendar facts (what day of the week a date was, when holidays, seasons or annual events happen), daylight and weather, travel time and distance, what an action requires (a key, a code, a licence, being awake, being present), what a habit or a past event implies about earlier experience, and what a term means in a trade or profession.

Rules:
1. t1Quote and t2Quote must be copied exactly, character for character, from witness answers (lines after "A:"). Never quote a question, an objection or a page header. Quote only the clause that carries the claim, not the whole answer.
2. Report each conflict once, from the clearest pair of quotes. Do not split one conflict into several items or merge separate conflicts into one.
3. If the witness corrects themselves within the same deposition ("sorry, I mean Thursday"), use the corrected statement.
4. The same number or time attached to different events is not a conflict.
5. Questions may be worded differently or asked in a different order in the second deposition; match answers by what they are about, not by question wording.
6. Do not give any confidence score, probability or rating.`;

const DEFENSE_SYSTEM_PROMPT = `You are opposing counsel. For each pair of statements below, look for an honest reading in which the witness told the truth both times, then say whether one exists.

- IMPRECISE_APPROXIMATION: ordinary rounding or estimation explains the difference.
- NON_EXCLUSIVE_COMPATIBLE: both statements can simply be true together.
- QUESTION_SCOPE_SHIFT: the two questions asked about different things.
- MEMORY_FADE_ONLY: the witness became less certain but did not reverse a fact.
- GENUINELY_IRRECONCILABLE: no honest reading makes both true.

Set reconcilable to false only for GENUINELY_IRRECONCILABLE. Return one entry per candidateId. Do not give any confidence score, probability or rating.`;

function formatTranscript(transcript: ParsedTranscript, label: 'DEPOSITION 1' | 'DEPOSITION 2'): string {
  const header = [
    `=== ${label} ===`,
    `Witness: ${transcript.metadata.witnessName ?? 'unknown'}`,
    `Date: ${transcript.metadata.depositionDate ?? 'unknown'}`,
    '',
  ];

  if (transcript.turns.length > 0) {
    const turns = transcript.turns.map((turn) => {
      const lines = [`[${turn.turnId}] (${turn.citation})`];
      if (turn.question.trim()) lines.push(`Q: ${turn.question}`);
      lines.push(`A: ${turn.answer}`);
      return lines.join('\n');
    });
    return `${header.join('\n')}${turns.join('\n\n')}`;
  }

  const narrative = transcript.lines
    .filter((line) => line.role === 'NARRATIVE' || line.role === 'ANSWER')
    .map((line) => `[L${line.lineNumber}] A: ${line.cleanText}`);
  return `${header.join('\n')}${narrative.join('\n')}`;
}

function buildExtractionPrompt(t1: ParsedTranscript, t2: ParsedTranscript): string {
  return [formatTranscript(t1, 'DEPOSITION 1'), formatTranscript(t2, 'DEPOSITION 2')].join('\n\n');
}

function buildDefensePrompt(t1: ParsedTranscript, t2: ParsedTranscript, candidates: LlmCandidate[]): string {
  const blocks = candidates.map((c) =>
    [
      `candidateId: ${c.id}`,
      `Topic: ${c.topic}`,
      `Deposition 1 question: ${c.t1ContextQuestion ?? '(none)'}`,
      `Deposition 1 answer: "${c.t1Quote}"`,
      `Deposition 2 question: ${c.t2ContextQuestion ?? '(none)'}`,
      `Deposition 2 answer: "${c.t2Quote}"`,
    ].join('\n'),
  );
  return [
    `Deposition 1 date: ${t1.metadata.depositionDate ?? 'unknown'}`,
    `Deposition 2 date: ${t2.metadata.depositionDate ?? 'unknown'}`,
    '',
    blocks.join('\n\n'),
  ].join('\n');
}

// ----------------------------------------------------------------------------
// Response normalisation: "" -> null for optional fields, then strict Zod parse
// ----------------------------------------------------------------------------

function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Validates the model's list item by item. Blank descriptive fields are filled
 * from the item's own quotes and topic; an item whose quotes, type or mechanism
 * are unusable is dropped (and logged) instead of failing the whole comparison.
 */
function normaliseExtraction(raw: unknown) {
  const payload = raw as { candidates?: unknown };
  if (!payload || !Array.isArray(payload.candidates)) {
    return LlmExtractionResponseSchema.parse(payload); // throws a ZodError with the shape problem
  }

  const kept: LlmCandidate[] = [];
  const dropped: string[] = [];
  payload.candidates.forEach((item, index) => {
    const c = { ...(item as Record<string, unknown>) };
    for (const key of ['t1TurnId', 't2TurnId', 't1ContextQuestion', 't2ContextQuestion']) {
      c[key] = emptyToNull(c[key]);
    }
    const t1 = text(c.t1Quote);
    const t2 = text(c.t2Quote);
    const topic = text(c.topic) || text(c.subjectEntity);
    c.topic = topic;
    c.subjectEntity = text(c.subjectEntity) || topic;

    const chain = { ...((c.inferenceChain as Record<string, unknown>) ?? {}) };
    chain.bridgingAssumption = emptyToNull(chain.bridgingAssumption);
    chain.premise1 = text(chain.premise1) || t1;
    chain.premise2 = text(chain.premise2) || t2;
    chain.conflictConclusion = text(chain.conflictConclusion) || topic;
    c.inferenceChain = chain;
    c.legalSignificance = text(c.legalSignificance) || text(chain.conflictConclusion);

    const script = { ...((c.impeachmentScript as Record<string, unknown>) ?? {}) };
    script.commit = text(script.commit) || `Have the witness confirm the later answer: "${t2}"`;
    script.credit = text(script.credit) || 'Establish that the earlier deposition was given under oath and reviewed by the witness.';
    script.confront = text(script.confront) || `Read the earlier answer aloud: "${t1}"`;
    c.impeachmentScript = script;

    const parsed = LlmCandidateSchema.safeParse(c);
    if (parsed.success) {
      kept.push(parsed.data);
    } else {
      dropped.push(`#${index + 1}: ${parsed.error.issues.map((i) => i.path.join('.') || i.code).join(', ')}`);
    }
  });

  if (dropped.length > 0) {
    console.warn(`[extractor] dropped ${dropped.length} unusable item(s): ${dropped.join('; ')}`);
  }
  if (kept.length === 0 && dropped.length > 0) {
    throw new ZodError([]);
  }
  return { candidates: kept };
}

// ----------------------------------------------------------------------------
// Provider calls
// ----------------------------------------------------------------------------

// Claude models that take `output_config.effort`.
const CLAUDE_EFFORT_MODEL = /^claude-(?:(?:opus|sonnet|fable|mythos|haiku)-5|opus-4-[5-8]|sonnet-4-6)/;
// Claude models that take the server-side refusal fallback (Haiku has none).
const CLAUDE_FALLBACK_MODEL = /^claude-(opus|sonnet|fable|mythos)-5/;
// OpenAI models that take reasoning_effort (gpt-4.1, the backup, does not).
const OPENAI_REASONING_MODEL = /^(o\d|gpt-5|gpt-6)/;

/** Extraction gets more reasoning: implied conflicts are found by thinking, not reading. */
type Effort = 'low' | 'high';

/** The parsed JSON, and the model that actually answered (a server-side fallback can differ). */
interface ModelReply {
  json: unknown;
  answeredBy: string;
}

async function callClaude(
  client: Anthropic,
  model: string,
  system: string,
  user: string,
  schema: JsonSchemaObject,
  effort: Effort,
  signal: AbortSignal | undefined,
): Promise<ModelReply> {
  const takesEffort = CLAUDE_EFFORT_MODEL.test(model);
  const takesFallback = CLAUDE_FALLBACK_MODEL.test(model);
  const stream = client.beta.messages.stream(
    {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: {
        format: { type: 'json_schema', schema },
        ...(takesEffort ? { effort } : {}),
      },
      ...(takesFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    },
    { signal },
  );
  const message = await stream.finalMessage();

  if (message.stop_reason === 'refusal') {
    throw new LlmExtractorError('Claude declined to analyse these transcripts.', 'REFUSED', 'anthropic');
  }
  if (message.stop_reason === 'max_tokens') {
    throw new LlmExtractorError(
      'The transcripts produced more findings than fit in one response. Try splitting them into shorter sections.',
      'TRUNCATED',
      'anthropic',
    );
  }
  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return { json: JSON.parse(text), answeredBy: message.model || model };
}

async function callOpenAi(
  client: OpenAI,
  model: string,
  system: string,
  user: string,
  schema: JsonSchemaObject,
  schemaName: string,
  effort: Effort,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const completion = await client.chat.completions.create(
    {
      model,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
      ...(OPENAI_REASONING_MODEL.test(model) ? { reasoning_effort: effort } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: schemaName, strict: true, schema },
      },
    },
    { signal },
  );

  const choice = completion.choices[0];
  if (choice?.message?.refusal) {
    throw new LlmExtractorError('OpenAI declined to analyse these transcripts.', 'REFUSED', 'openai');
  }
  if (choice?.finish_reason === 'length') {
    throw new LlmExtractorError(
      'The transcripts produced more findings than fit in one response. Try splitting them into shorter sections.',
      'TRUNCATED',
      'openai',
    );
  }
  const content = choice?.message?.content;
  if (!content) {
    throw new LlmExtractorError('OpenAI returned an empty response.', 'SCHEMA_VALIDATION', 'openai');
  }
  return JSON.parse(content);
}

// ----------------------------------------------------------------------------
// Error mapping
// ----------------------------------------------------------------------------

function describeError(err: unknown): { status?: number; type?: string; code?: string; message: string } {
  if (typeof err !== 'object' || err === null) return { message: String(err) };
  const e = err as Record<string, unknown>;
  const nested = (typeof e.error === 'object' && e.error !== null ? e.error : {}) as Record<string, unknown>;
  const inner = (typeof nested.error === 'object' && nested.error !== null ? nested.error : {}) as Record<string, unknown>;
  const pick = (k: string) =>
    [e[k], nested[k], inner[k]].find((v): v is string => typeof v === 'string');
  return {
    status: typeof e.status === 'number' ? e.status : undefined,
    type: pick('type'),
    code: pick('code'),
    message: typeof e.message === 'string' ? e.message : 'Unexpected provider error',
  };
}

function isModelUnavailable(info: ReturnType<typeof describeError>): boolean {
  if (info.status === 404 || info.code === 'model_not_found' || info.type === 'not_found_error') return true;
  return info.status === 400 && /model/i.test(info.message) && /(not found|does not exist|not supported|unavailable|access)/i.test(info.message);
}

function toExtractorError(err: unknown, provider: LlmProviderUsed): LlmExtractorError {
  if (err instanceof LlmExtractorError) return err;
  const name = provider === 'openai' ? 'OpenAI' : 'Anthropic';

  if (err instanceof ZodError || err instanceof SyntaxError) {
    return new LlmExtractorError(`${name} returned a response in an unexpected format.`, 'SCHEMA_VALIDATION', provider);
  }

  const info = describeError(err);
  const quota =
    info.type === 'insufficient_quota' ||
    info.code === 'insufficient_quota' ||
    info.code === 'organization_spend_limit_exceeded' ||
    /credit balance|spend limit|insufficient.?quota|billing/i.test(info.message);
  if (quota) {
    return new LlmExtractorError(
      `Your ${name} account has run out of credit or reached its spending limit. Add credit or raise the limit in the ${name} dashboard, then try again.`,
      'QUOTA_EXCEEDED',
      provider,
    );
  }
  if (info.status === 401 || info.status === 403 || info.type === 'authentication_error') {
    return new LlmExtractorError(`${name} rejected the API key. Check that it is correct and active.`, 'INVALID_API_KEY', provider);
  }
  if (info.status === 429 || info.type === 'rate_limit_error') {
    return new LlmExtractorError(`${name} is rate-limiting requests. Wait a minute and try again.`, 'RATE_LIMITED', provider);
  }
  return new LlmExtractorError(`${name} request failed: ${info.message}`, 'PROVIDER_ERROR', provider);
}

async function withModelFallback<T>(
  provider: LlmProviderUsed,
  models: string[],
  call: (model: string) => Promise<T>,
  signal: AbortSignal | undefined,
): Promise<{ data: T; modelUsed: string }> {
  let lastError: unknown;
  for (const model of models) {
    try {
      return { data: await call(model), modelUsed: model };
    } catch (err) {
      // Cancelled by the caller: not a provider failure, so no backup model and no error mapping.
      if (signal?.aborted) throw err;
      lastError = err;
      if (err instanceof LlmExtractorError || err instanceof ZodError || err instanceof SyntaxError) break;
      if (!isModelUnavailable(describeError(err))) break;
    }
  }
  throw toExtractorError(lastError, provider);
}

// ----------------------------------------------------------------------------
// Entry point
// ----------------------------------------------------------------------------

function resolveProvider(params: ExtractWithLlmParams): { provider: LlmProviderUsed; apiKey: string } {
  const openAiKey = (params.openAiApiKey ?? process.env.OPENAI_API_KEY ?? '').trim();
  const anthropicKey = (params.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();

  if (params.provider === 'anthropic' || (params.provider === 'auto' && anthropicKey)) {
    if (!anthropicKey) throw new LlmExtractorError('No Anthropic API key is configured.', 'MISSING_API_KEY', 'anthropic');
    return { provider: 'anthropic', apiKey: anthropicKey };
  }
  if (!openAiKey) {
    throw new LlmExtractorError('No API key is configured. Add ANTHROPIC_API_KEY or OPENAI_API_KEY to .env.local.', 'MISSING_API_KEY');
  }
  return { provider: 'openai', apiKey: openAiKey };
}

function modelChain(provider: LlmProviderUsed, requested?: string): string[] {
  const list =
    provider === 'anthropic'
      ? [requested, process.env.ANTHROPIC_MODEL, DEFAULT_ANTHROPIC_MODEL, ANTHROPIC_BACKUP_MODEL]
      : [requested, process.env.OPENAI_MODEL, DEFAULT_OPENAI_MODEL, OPENAI_BACKUP_MODEL];
  return [...new Set(list.map((m) => m?.trim()).filter((m): m is string => Boolean(m)))];
}

export async function extractWithLlm(params: ExtractWithLlmParams): Promise<LlmExtractionResult> {
  const { provider, apiKey } = resolveProvider(params);
  const models = modelChain(provider, params.model);

  const anthropic = provider === 'anthropic' ? new Anthropic({ apiKey, timeout: REQUEST_TIMEOUT_MS }) : null;
  const openai = provider === 'openai' ? new OpenAI({ apiKey, timeout: REQUEST_TIMEOUT_MS }) : null;

  const { signal } = params;
  const ask = (model: string, system: string, user: string, schema: JsonSchemaObject, name: string, effort: Effort) =>
    anthropic
      ? callClaude(anthropic, model, system, user, schema, effort, signal)
      : callOpenAi(openai!, model, system, user, schema, name, effort, signal).then((json): ModelReply => ({ json, answeredBy: model }));

  const extraction = await withModelFallback(
    provider,
    models,
    async (model) => {
      const reply = await ask(model, EXTRACTION_SYSTEM_PROMPT, buildExtractionPrompt(params.transcript1, params.transcript2), EXTRACTION_JSON_SCHEMA, 'contradiction_candidates', 'high');
      return { ...normaliseExtraction(reply.json), answeredBy: reply.answeredBy };
    },
    signal,
  );
  const candidates = extraction.data.candidates;
  // Reported to the user: the model that answered. The defense pass asks the same requested model.
  const modelUsed = extraction.data.answeredBy;
  const requestedModel = extraction.modelUsed;

  if (params.enableDefenseReconciler === false || candidates.length === 0) {
    return { candidates, rebuttals: [], providerUsed: provider, modelUsed, defenseReconcilerUsed: false };
  }

  try {
    const defense = await withModelFallback(
      provider,
      [requestedModel],
      async (model) =>
        DefenseReconcilerResponseSchema.parse(
          (await ask(model, DEFENSE_SYSTEM_PROMPT, buildDefensePrompt(params.transcript1, params.transcript2, candidates), DEFENSE_RECONCILER_JSON_SCHEMA, 'defense_rebuttals', 'low')).json,
        ),
      signal,
    );
    const ids = new Set(candidates.map((c) => c.id));
    const seen = new Set<string>();
    const rebuttals = defense.data.rebuttals.filter((r) => {
      if (!ids.has(r.candidateId) || seen.has(r.candidateId)) return false;
      seen.add(r.candidateId);
      return true;
    });
    return { candidates, rebuttals, providerUsed: provider, modelUsed, defenseReconcilerUsed: rebuttals.length > 0 };
  } catch (err) {
    // A cancel ends the whole run; any other failure of this optional second opinion keeps the extraction.
    if (signal?.aborted) throw err;
    return { candidates, rebuttals: [], providerUsed: provider, modelUsed, defenseReconcilerUsed: false };
  }
}
