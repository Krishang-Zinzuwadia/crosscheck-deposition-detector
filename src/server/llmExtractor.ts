import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { ZodError } from 'zod';
import {
  DefenseReconcilerResponseSchema,
  LlmExtractionResponseSchema,
  type DefenseRebuttal,
  type LlmCandidate,
  type LlmProviderPreference,
  type ParsedTranscript,
} from '../engine/types';

// ============================================================================
// PUBLIC TYPES & ERROR CLASS
// ============================================================================

export type LlmProviderUsed = 'openai' | 'anthropic';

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
  | 'RATE_LIMITED'
  | 'SCHEMA_VALIDATION'
  | 'PROVIDER_ERROR';

export class LlmExtractorError extends Error {
  public readonly code: LlmExtractorErrorCode;
  public readonly statusCode: number;
  public readonly provider?: LlmProviderUsed;

  constructor(
    message: string,
    code: LlmExtractorErrorCode,
    statusCode: number,
    provider?: LlmProviderUsed,
  ) {
    super(message);
    this.name = 'LlmExtractorError';
    this.code = code;
    this.statusCode = statusCode;
    this.provider = provider;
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
}

// ============================================================================
// CONSTANTS & STRICT JSON SCHEMAS (ZERO CONFIDENCE / SCORE FIELDS!)
// ============================================================================

const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 8_000;
const CLIENT_TIMEOUT_MS = 60_000;

const DEFAULT_OPENAI_MODELS = ['gpt-4.1', 'gpt-4o'] as const;
const DEFAULT_ANTHROPIC_MODELS = ['claude-sonnet-5-5', 'claude-sonnet-4-6'] as const;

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

interface StrictJsonSchemaObject {
  type: 'object';
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
  [key: string]: unknown;
}

/**
 * HARD RULE: Strictly forbids any `confidence`, `score`, `probability`, or
 * `certainty` field via `additionalProperties: false` at every object level.
 * Confidence math is 100% deterministic in Stage 3 (`src/engine/confidence.ts`).
 */
export const EXTRACTION_JSON_SCHEMA: StrictJsonSchemaObject = {
  type: 'object',
  properties: {
    candidates: {
      type: 'array',
      description:
        'List of candidate discrepancies between Deposition 1 and Deposition 2, including borderline approximations or non-exclusive additions for Stage 3 deterministic audit.',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Unique concise identifier (e.g., "cand-1", "cand-2").',
          },
          topic: {
            type: 'string',
            description: 'Concise legal topic label summarizing the factual issue.',
          },
          t1TurnId: {
            type: ['string', 'null'],
            description:
              'Exact turnId from Transcript 1 (e.g., "T1-Q1"), or null if narrative without turn IDs.',
          },
          t2TurnId: {
            type: ['string', 'null'],
            description:
              'Exact turnId from Transcript 2 (e.g., "T2-Q1"), or null if narrative without turn IDs.',
          },
          t1Quote: {
            type: 'string',
            description:
              'Exact verbatim substring from a witness A: answer in Transcript 1. NEVER quote examiner Q: lines or attorney objections.',
          },
          t2Quote: {
            type: 'string',
            description:
              'Exact verbatim substring from a witness A: answer in Transcript 2. NEVER quote examiner Q: lines or attorney objections.',
          },
          t1ContextQuestion: {
            type: ['string', 'null'],
            description: 'Corresponding examiner Q: question in Transcript 1, or null if none.',
          },
          t2ContextQuestion: {
            type: ['string', 'null'],
            description: 'Corresponding examiner Q: question in Transcript 2, or null if none.',
          },
          candidateType: {
            type: 'string',
            enum: [...CONTRADICTION_TYPES],
            description:
              'Initial semantic classification: DIRECT, INFERENTIAL, or FALSE_POSITIVE.',
          },
          contradictionMechanism: {
            type: 'string',
            enum: [...CONTRADICTION_MECHANISMS],
            description: 'Specific linguistic or logical mechanism underlying the candidate.',
          },
          inferenceChain: {
            type: 'object',
            properties: {
              premise1: {
                type: 'string',
                description: 'Factual proposition established by the Deposition 1 witness answer.',
              },
              premise2: {
                type: 'string',
                description: 'Factual proposition established by the Deposition 2 witness answer.',
              },
              bridgingAssumption: {
                type: ['string', 'null'],
                description:
                  'Explicit assumption connecting premise1 and premise2, or null if purely direct logical conflict.',
              },
              conflictConclusion: {
                type: 'string',
                description:
                  'Why the two premises conflict, or why they are compatible if FALSE_POSITIVE.',
              },
            },
            required: ['premise1', 'premise2', 'bridgingAssumption', 'conflictConclusion'],
            additionalProperties: false,
          },
          subjectEntity: {
            type: 'string',
            description: 'Primary person, event, document, dollar amount, or location at issue.',
          },
          legalSignificance: {
            type: 'string',
            description:
              'Courtroom impeachment significance under FRE 613, or explanation of why counsel should not impeach on a FALSE_POSITIVE.',
          },
          impeachmentScript: {
            type: 'object',
            properties: {
              commit: {
                type: 'string',
                description:
                  'FRE 613 Commit step: Lock the witness into their second deposition statement.',
              },
              credit: {
                type: 'string',
                description:
                  'FRE 613 Credit step: Establish the oath, court reporter, and reliability of the first deposition.',
              },
              confront: {
                type: 'string',
                description:
                  'FRE 613 Confront step: Read the exact verbatim quote from Deposition 1 to expose the inconsistency.',
              },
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

/**
 * HARD RULE: Strictly forbids any `confidence`, `score`, `probability`, or
 * `certainty` field via `additionalProperties: false`.
 */
export const DEFENSE_RECONCILER_JSON_SCHEMA: StrictJsonSchemaObject = {
  type: 'object',
  properties: {
    rebuttals: {
      type: 'array',
      description: 'Independent defense-counsel reconciliation assessment for each candidate.',
      items: {
        type: 'object',
        properties: {
          candidateId: {
            type: 'string',
            description: 'Exact id of the candidate being evaluated.',
          },
          reconcilable: {
            type: 'boolean',
            description:
              'True if a credible, intellectually honest reading reconciles both answers as truthful; false if genuinely irreconcilable.',
          },
          reconciliationBasis: {
            type: 'string',
            enum: [...RECONCILIATION_BASES],
            description: 'Primary legal/linguistic ground for reconciliation or irreconcilability.',
          },
          defenseArgument: {
            type: 'string',
            description:
              'Strongest redirect or motion-in-limine argument opposing defense counsel would advance to reconcile the two statements (or candid concession if irreconcilable).',
          },
          counterImpeachmentTip: {
            type: 'string',
            description:
              'Practical courtroom guidance for cross-examining counsel on neutralizing the defense rebuttal (or advice to drop the point if genuinely reconcilable).',
          },
        },
        required: [
          'candidateId',
          'reconcilable',
          'reconciliationBasis',
          'defenseArgument',
          'counterImpeachmentTip',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['rebuttals'],
  additionalProperties: false,
};

// ============================================================================
// PROMPT ENGINEERING (ROLE 1: PROSECUTOR & ROLE 2: DEFENSE COUNSEL)
// ============================================================================

const PROSECUTOR_SYSTEM_PROMPT = `You are a senior trial litigator and forensic deposition analyst operating under Federal Rule of Evidence 613.
Your task is to compare two sworn deposition transcripts of the same witness (Transcript 1 and Transcript 2) and extract every potential testimonial discrepancy for downstream deterministic verification.

STRICT EXTRACTION RULES:
1. VERBATIM WITNESS ANSWERS ONLY:
   - \`t1Quote\` MUST be an exact, character-for-character verbatim substring taken ONLY from an \`A:\` witness answer in Transcript 1.
   - \`t2Quote\` MUST be an exact, character-for-character verbatim substring taken ONLY from an \`A:\` witness answer in Transcript 2.
   - NEVER quote from examiner \`Q:\` lines, page headers, or stripped attorney objections.
   - Copy the matching \`turnId\` (e.g. "T1-Q1", "T2-Q3") into \`t1TurnId\` / \`t2TurnId\` and the corresponding \`Q:\` text into \`t1ContextQuestion\` / \`t2ContextQuestion\`.
2. HIGH-RECALL SURFACING FOR TRANSPARENT AUDIT:
   - Surface all genuine DIRECT contradictions (explicit negations, mutually exclusive states, knowledge reversals, material quantitative/temporal conflicts, impeachment by omission).
   - Surface all INFERENTIAL contradictions (simultaneous physical impossibilities, chronological inversions, implicit inferences, question-scope or role/capacity equivocations).
   - ALSO surface borderline approximate-time/number/unit variations, compatible non-exclusive additions, consistent rephrasings, and pure memory-uncertainty pairs using the appropriate \`contradictionMechanism\` (\`APPROXIMATE_VARIANCE\`, \`NON_EXCLUSIVE_ADDITION\`, \`CONSISTENT_REPHRASING\`, \`MEMORY_UNCERTAINTY_ONLY\`) and \`candidateType\` (\`FALSE_POSITIVE\` when clearly compatible) so the downstream deterministic Stage 3 auditor can verify and suppress them transparently.
3. EXPLICIT INFERENCE CHAIN:
   - Decompose every candidate into \`premise1\`, \`premise2\`, \`bridgingAssumption\` (\`null\` if purely direct logical conflict, otherwise the exact connecting assumption), and \`conflictConclusion\`.
4. COURTROOM-READY FRE 613 IMPEACHMENT SCRIPT:
   - Write crisp, realistic \`commit\`, \`credit\`, and \`confront\` prompts referencing the witness, deposition date, and verbatim prior quote. For \`FALSE_POSITIVE\` items, advise counsel not to impeach and explain why.
5. HARD PROHIBITION ON NUMERIC SCORES:
   - NEVER output any confidence score, probability, certainty rating, or extra fields. All confidence scoring is computed 100% deterministically downstream.`;

const DEFENSE_COUNSEL_SYSTEM_PROMPT = `Act as opposing defense counsel trying to reconcile Statement A (Deposition 1) and Statement B (Deposition 2) as both truthfully consistent.

Your role is an independent adversarial check on the prosecution's candidate list:
1. For EVERY candidate provided, examine the exact \`Q:\` context questions, verbatim witness \`A:\` quotes, and elapsed time between depositions.
2. Zealously look for any intellectually honest way both sworn answers can be simultaneously truthful:
   - \`IMPRECISE_APPROXIMATION\`: natural rounding, hedged clock estimates, unit conversions, or rough counts within ordinary recall tolerance.
   - \`NON_EXCLUSIVE_COMPATIBLE\`: two compatible activities, additive details, or hyponym refinement (e.g., general category followed by specific detail).
   - \`QUESTION_SCOPE_SHIFT\`: the examiner shifted the scope, venue, verb, or role/capacity between Question 1 and Question 2.
   - \`MEMORY_FADE_ONLY\`: hedged epistemic uncertainty or natural memory fade over months without an affirmative factual reversal.
   - \`GENUINELY_IRRECONCILABLE\`: no intellectually honest reading can reconcile both sworn answers; concede irreconcilability candidly.
3. Set \`reconcilable: false\` ONLY when \`reconciliationBasis === "GENUINELY_IRRECONCILABLE"\`, and \`reconcilable: true\` otherwise.
4. Provide:
   - \`defenseArgument\`: the sharpest courtroom redirect or motion-in-limine argument defense counsel would raise (or candid concession if irreconcilable).
   - \`counterImpeachmentTip\`: actionable tactical guidance for cross-examining counsel on how to overcome that defense argument—or a clear warning to drop the point if reconcilable.
5. Return exactly one rebuttal entry per \`candidateId\`. NEVER output any confidence score, probability, or extra fields.`;

function formatParsedTranscriptForPrompt(
  transcript: ParsedTranscript,
  slotLabel: 'TRANSCRIPT 1' | 'TRANSCRIPT 2',
): string {
  const headerLines: string[] = [
    `=== ${slotLabel} (${transcript.label}) ===`,
    `Title: ${transcript.metadata.title}`,
    `Witness: ${transcript.metadata.witnessName ?? 'Unknown'}`,
    `Deposition Date: ${transcript.metadata.depositionDate ?? 'Unknown'}`,
  ];

  if (transcript.metadata.caseCaption) {
    headerLines.push(`Case Caption: ${transcript.metadata.caseCaption}`);
  }
  headerLines.push(
    `Parsed Turns: ${transcript.totalTurns} (Stripped Objections: ${transcript.totalObjections})`,
    '',
  );

  if (transcript.turns.length > 0) {
    const turnBlocks = transcript.turns.map((turn) => {
      const lines: string[] = [`[${turn.turnId}] (${turn.citation})`];
      if (turn.question.trim().length > 0) {
        lines.push(`Q: ${turn.question}`);
      }
      if (turn.objections.length > 0) {
        lines.push(
          `(${turn.objections.length} attorney objection${turn.objections.length === 1 ? '' : 's'} stripped from witness span)`,
        );
      }
      lines.push(`A: ${turn.answer}`);
      return lines.join('\n');
    });
    return `${headerLines.join('\n')}${turnBlocks.join('\n\n')}`;
  }

  const narrativeLines = transcript.lines
    .filter((line) => line.role === 'NARRATIVE' || line.role === 'ANSWER')
    .map((line) => `[L${line.lineNumber}] A: ${line.cleanText}`);

  return `${headerLines.join('\n')}${narrativeLines.join('\n')}`;
}

function buildProsecutorUserPrompt(
  transcript1: ParsedTranscript,
  transcript2: ParsedTranscript,
): string {
  return [
    'Analyze the following two sworn deposition transcripts of the same witness and extract all contradiction candidates (including borderline approximations or non-exclusive additions for Stage 3 deterministic audit).',
    'Remember: t1Quote MUST be a verbatim substring of an A: witness answer in TRANSCRIPT 1, and t2Quote MUST be a verbatim substring of an A: witness answer in TRANSCRIPT 2.',
    '',
    formatParsedTranscriptForPrompt(transcript1, 'TRANSCRIPT 1'),
    '',
    formatParsedTranscriptForPrompt(transcript2, 'TRANSCRIPT 2'),
  ].join('\n');
}

function buildDefenseReconcilerUserPrompt(
  transcript1: ParsedTranscript,
  transcript2: ParsedTranscript,
  candidates: LlmCandidate[],
): string {
  const witness =
    transcript1.metadata.witnessName ??
    transcript2.metadata.witnessName ??
    'the witness';
  const date1 = transcript1.metadata.depositionDate ?? 'Deposition 1 (date unspecified)';
  const date2 = transcript2.metadata.depositionDate ?? 'Deposition 2 (date unspecified)';

  const candidateBlocks = candidates.map((candidate, index) => {
    return [
      `--- Candidate ${index + 1} ---`,
      `candidateId: ${candidate.id}`,
      `Topic: ${candidate.topic}`,
      `Subject Entity: ${candidate.subjectEntity}`,
      `Deposition 1 Question: ${candidate.t1ContextQuestion ?? '(none)'}`,
      `Statement A (Deposition 1 Witness Answer): "${candidate.t1Quote}"`,
      `Deposition 2 Question: ${candidate.t2ContextQuestion ?? '(none)'}`,
      `Statement B (Deposition 2 Witness Answer): "${candidate.t2Quote}"`,
    ].join('\n');
  });

  return [
    `Witness: ${witness}`,
    `Deposition 1 Date: ${date1}`,
    `Deposition 2 Date: ${date2}`,
    `Total Candidates to Reconcile: ${candidates.length}`,
    '',
    'Evaluate every candidate below independently as opposing defense counsel and return one rebuttal per candidateId:',
    '',
    candidateBlocks.join('\n\n'),
  ].join('\n');
}

// ============================================================================
// PROVIDER RESOLUTION, MODEL CHAINS & RESILIENCE HELPERS
// ============================================================================

interface ResolvedProvider {
  provider: LlmProviderUsed;
  apiKey: string;
}

function resolveProviderAndKey(params: ExtractWithLlmParams): ResolvedProvider {
  const openAiKey = (params.openAiApiKey ?? process.env.OPENAI_API_KEY ?? '').trim();
  const anthropicKey = (params.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();

  if (params.provider === 'openai') {
    if (!openAiKey) {
      throw new LlmExtractorError(
        'OpenAI provider was requested, but no OpenAI API key was configured (OPENAI_API_KEY).',
        'MISSING_API_KEY',
        401,
        'openai',
      );
    }
    return { provider: 'openai', apiKey: openAiKey };
  }

  if (params.provider === 'anthropic') {
    if (!anthropicKey) {
      throw new LlmExtractorError(
        'Anthropic provider was requested, but no Anthropic API key was configured (ANTHROPIC_API_KEY).',
        'MISSING_API_KEY',
        401,
        'anthropic',
      );
    }
    return { provider: 'anthropic', apiKey: anthropicKey };
  }

  // 'auto': OpenAI primary, Anthropic fallback
  if (openAiKey) {
    return { provider: 'openai', apiKey: openAiKey };
  }
  if (anthropicKey) {
    return { provider: 'anthropic', apiKey: anthropicKey };
  }

  throw new LlmExtractorError(
    'No LLM API key configured. Provide OPENAI_API_KEY (primary) or ANTHROPIC_API_KEY (fallback) to run live extraction.',
    'MISSING_API_KEY',
    401,
  );
}

function buildModelChain(provider: LlmProviderUsed, requestedModel?: string): string[] {
  const rawModels: Array<string | undefined> =
    provider === 'openai'
      ? [requestedModel, process.env.OPENAI_MODEL, ...DEFAULT_OPENAI_MODELS]
      : [requestedModel, process.env.ANTHROPIC_MODEL, ...DEFAULT_ANTHROPIC_MODELS];

  const seen = new Set<string>();
  const chain: string[] = [];
  for (const candidate of rawModels) {
    const trimmed = candidate?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      chain.push(trimmed);
    }
  }
  return chain;
}

interface InspectedError {
  status?: number;
  code?: string;
  type?: string;
  message: string;
  retryAfterMs?: number;
}

function parseRetryAfterHeader(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }

  let rawValue: string | null | undefined;
  if ('get' in headers && typeof headers.get === 'function') {
    const val = (headers as { get: (name: string) => string | null }).get('retry-after');
    rawValue = val;
  } else {
    const record = headers as Record<string, unknown>;
    const candidate = record['retry-after'] ?? record['Retry-After'];
    if (typeof candidate === 'string') {
      rawValue = candidate;
    }
  }

  if (!rawValue) {
    return undefined;
  }
  const seconds = Number(rawValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(Math.round(seconds * 1000), 250), MAX_RETRY_DELAY_MS);
  }
  return undefined;
}

function inspectProviderError(err: unknown): InspectedError {
  if (typeof err !== 'object' || err === null) {
    return { message: String(err) };
  }

  const record = err as Record<string, unknown>;
  const status = typeof record.status === 'number' ? record.status : undefined;
  const code = typeof record.code === 'string' ? record.code : undefined;
  const type = typeof record.type === 'string' ? record.type : undefined;
  const message =
    typeof record.message === 'string' && record.message.length > 0
      ? record.message
      : 'Unexpected LLM provider error';

  let nestedType: string | undefined;
  let nestedCode: string | undefined;
  if (typeof record.error === 'object' && record.error !== null) {
    const nested = record.error as Record<string, unknown>;
    if (typeof nested.type === 'string') nestedType = nested.type;
    if (typeof nested.code === 'string') nestedCode = nested.code;
  }

  return {
    status,
    code: code ?? nestedCode,
    type: type ?? nestedType,
    message,
    retryAfterMs: parseRetryAfterHeader(record.headers),
  };
}

function isModelNotFoundError(info: InspectedError): boolean {
  if (info.status === 404) {
    return true;
  }
  if (info.code === 'model_not_found' || info.type === 'not_found_error') {
    return true;
  }
  return /\bmodel\b.*\b(not found|does not exist|unavailable)\b/i.test(info.message);
}

function isAuthError(info: InspectedError): boolean {
  if (info.status === 401 || info.status === 403) {
    return true;
  }
  return (
    info.code === 'invalid_api_key' ||
    info.type === 'authentication_error' ||
    info.type === 'permission_error'
  );
}

function isRetryableTransientError(err: unknown, info: InspectedError): boolean {
  if (
    info.status === 429 ||
    info.status === 503 ||
    info.status === 529 ||
    info.status === 500 ||
    info.status === 502 ||
    info.status === 504
  ) {
    return true;
  }
  if (info.type === 'overloaded_error' || info.type === 'rate_limit_error') {
    return true;
  }
  if (
    err instanceof OpenAI.APIConnectionError ||
    err instanceof OpenAI.APIConnectionTimeoutError ||
    err instanceof Anthropic.APIConnectionError ||
    err instanceof Anthropic.APIConnectionTimeoutError
  ) {
    return true;
  }
  return false;
}

function classifyProviderError(err: unknown, provider: LlmProviderUsed): LlmExtractorError {
  if (err instanceof LlmExtractorError) {
    return err;
  }

  if (err instanceof ZodError) {
    const issues = err.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    return new LlmExtractorError(
      `LLM response failed strict schema validation (${issues}).`,
      'SCHEMA_VALIDATION',
      502,
      provider,
    );
  }

  if (err instanceof SyntaxError) {
    return new LlmExtractorError(
      `LLM returned malformed JSON: ${err.message}`,
      'SCHEMA_VALIDATION',
      502,
      provider,
    );
  }

  const info = inspectProviderError(err);
  const providerName = provider === 'openai' ? 'OpenAI' : 'Anthropic';

  if (isAuthError(info)) {
    return new LlmExtractorError(
      `${providerName} API key was rejected. Please verify your API key and permissions.`,
      'INVALID_API_KEY',
      401,
      provider,
    );
  }

  if (info.status === 429 || info.type === 'rate_limit_error') {
    return new LlmExtractorError(
      `${providerName} API rate limit exceeded after retries. Please retry shortly.`,
      'RATE_LIMITED',
      429,
      provider,
    );
  }

  return new LlmExtractorError(
    `${providerName} extraction failed (${info.status ?? 'network'}): ${info.message}`,
    'PROVIDER_ERROR',
    info.status && info.status >= 400 && info.status < 600 ? info.status : 502,
    provider,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function runWithModelFallbackAndRetries<T>(
  provider: LlmProviderUsed,
  modelChain: string[],
  invokeModel: (model: string) => Promise<T>,
): Promise<{ data: T; modelUsed: string }> {
  let lastError: unknown = null;

  for (let modelIndex = 0; modelIndex < modelChain.length; modelIndex += 1) {
    const model = modelChain[modelIndex]!;
    let moveToNextModel = false;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const data = await invokeModel(model);
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;

        // Schema validation errors or explicitly classified non-retryable errors stop immediately
        if (err instanceof LlmExtractorError || err instanceof ZodError || err instanceof SyntaxError) {
          throw classifyProviderError(err, provider);
        }

        const info = inspectProviderError(err);

        if (isAuthError(info)) {
          throw classifyProviderError(err, provider);
        }

        // If this model does not exist / is unavailable, immediately try the next model in the fallback chain
        if (isModelNotFoundError(info) && modelIndex < modelChain.length - 1) {
          moveToNextModel = true;
          break;
        }

        if (isRetryableTransientError(err, info) && attempt < MAX_RETRIES) {
          const jitterMs = Math.floor(Math.random() * 150);
          const backoffMs = Math.min(
            BASE_RETRY_DELAY_MS * 2 ** attempt + jitterMs,
            MAX_RETRY_DELAY_MS,
          );
          const delayMs = info.retryAfterMs ?? backoffMs;
          await sleep(delayMs);
          continue;
        }

        throw classifyProviderError(err, provider);
      }
    }

    if (moveToNextModel) {
      continue;
    }
  }

  throw classifyProviderError(lastError, provider);
}

// ============================================================================
// PROVIDER-SPECIFIC STRUCTURED CALLS (OPENAI PRIMARY + ANTHROPIC FALLBACK)
// ============================================================================

async function callOpenAiStructured(
  client: OpenAI,
  model: string,
  schemaName: string,
  schema: StrictJsonSchemaObject,
  systemPrompt: string,
  userPrompt: string,
): Promise<unknown> {
  const completion = await client.chat.completions.create({
    model,
    temperature: 0.1,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: schemaName,
        strict: true,
        schema,
      },
    },
  });

  const choice = completion.choices[0];
  if (!choice?.message) {
    throw new LlmExtractorError(
      'OpenAI returned an empty completion without a message payload.',
      'SCHEMA_VALIDATION',
      502,
      'openai',
    );
  }

  if (choice.message.refusal) {
    throw new LlmExtractorError(
      `OpenAI refused structured output request: ${choice.message.refusal}`,
      'PROVIDER_ERROR',
      502,
      'openai',
    );
  }

  const content = choice.message.content;
  if (!content || content.trim().length === 0) {
    throw new LlmExtractorError(
      'OpenAI returned empty structured output content.',
      'SCHEMA_VALIDATION',
      502,
      'openai',
    );
  }

  return JSON.parse(content) as unknown;
}

async function callAnthropicStructured(
  client: Anthropic,
  model: string,
  toolName: string,
  toolDescription: string,
  schema: StrictJsonSchemaObject,
  systemPrompt: string,
  userPrompt: string,
): Promise<unknown> {
  const message = await client.messages.create({
    model,
    max_tokens: 8192,
    temperature: 0.1,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
    tools: [
      {
        name: toolName,
        description: toolDescription,
        input_schema: schema,
      },
    ],
    tool_choice: {
      type: 'tool',
      name: toolName,
    },
  });

  const toolUseBlock = message.content.find(
    (block): block is Anthropic.ToolUseBlock =>
      block.type === 'tool_use' && block.name === toolName,
  );

  if (!toolUseBlock) {
    throw new LlmExtractorError(
      `Anthropic did not invoke required structured tool "${toolName}".`,
      'SCHEMA_VALIDATION',
      502,
      'anthropic',
    );
  }

  return toolUseBlock.input;
}

// ============================================================================
// MAIN ENTRYPOINT: ROLE 1 (PROSECUTOR) + ROLE 2 (DEFENSE COUNSEL)
// ============================================================================

export async function extractWithLlm(
  params: ExtractWithLlmParams,
): Promise<LlmExtractionResult> {
  const { provider, apiKey } = resolveProviderAndKey(params);
  const modelChain = buildModelChain(provider, params.model);

  const openAiClient =
    provider === 'openai'
      ? new OpenAI({ apiKey, maxRetries: 0, timeout: CLIENT_TIMEOUT_MS })
      : null;

  const anthropicClient =
    provider === 'anthropic'
      ? new Anthropic({ apiKey, maxRetries: 0, timeout: CLIENT_TIMEOUT_MS })
      : null;

  const prosecutorUserPrompt = buildProsecutorUserPrompt(
    params.transcript1,
    params.transcript2,
  );

  // --------------------------------------------------------------------------
  // ROLE 1 — Prosecutor (Semantic Claim & Contradiction Candidate Extractor)
  // --------------------------------------------------------------------------
  const extractionOutcome = await runWithModelFallbackAndRetries(
    provider,
    modelChain,
    async (model) => {
      const rawPayload =
        provider === 'openai'
          ? await callOpenAiStructured(
              openAiClient!,
              model,
              'deposition_extraction',
              EXTRACTION_JSON_SCHEMA,
              PROSECUTOR_SYSTEM_PROMPT,
              prosecutorUserPrompt,
            )
          : await callAnthropicStructured(
              anthropicClient!,
              model,
              'record_contradiction_candidates',
              'Record structured deposition contradiction candidates with verbatim witness quotes, inference chains, and FRE 613 impeachment scripts. Never include confidence or probability scores.',
              EXTRACTION_JSON_SCHEMA,
              PROSECUTOR_SYSTEM_PROMPT,
              prosecutorUserPrompt,
            );

      // Strictly validates against `.strict()` Zod schema (rejects any confidence/score field)
      return LlmExtractionResponseSchema.parse(rawPayload);
    },
  );

  const candidates = extractionOutcome.data.candidates;
  const modelUsed = extractionOutcome.modelUsed;

  // --------------------------------------------------------------------------
  // ROLE 2 — Defense Counsel (Independent Adversarial Reconciler)
  // --------------------------------------------------------------------------
  const shouldRunDefenseReconciler =
    params.enableDefenseReconciler !== false && candidates.length > 0;

  if (!shouldRunDefenseReconciler) {
    return {
      candidates,
      rebuttals: [],
      providerUsed: provider,
      modelUsed,
      defenseReconcilerUsed: false,
    };
  }

  const defenseUserPrompt = buildDefenseReconcilerUserPrompt(
    params.transcript1,
    params.transcript2,
    candidates,
  );

  // Start Role 2 with the exact model that succeeded in Role 1, keeping the fallback chain
  const reconcilerModelChain = [
    modelUsed,
    ...modelChain.filter((candidateModel) => candidateModel !== modelUsed),
  ];

  try {
    const reconcilerOutcome = await runWithModelFallbackAndRetries(
      provider,
      reconcilerModelChain,
      async (model) => {
        const rawPayload =
          provider === 'openai'
            ? await callOpenAiStructured(
                openAiClient!,
                model,
                'defense_reconciliation',
                DEFENSE_RECONCILER_JSON_SCHEMA,
                DEFENSE_COUNSEL_SYSTEM_PROMPT,
                defenseUserPrompt,
              )
            : await callAnthropicStructured(
                anthropicClient!,
                model,
                'record_defense_rebuttals',
                'Record independent defense counsel reconciliation arguments and counter-impeachment tips for each candidate without any confidence scores.',
                DEFENSE_RECONCILER_JSON_SCHEMA,
                DEFENSE_COUNSEL_SYSTEM_PROMPT,
                defenseUserPrompt,
              );

        return DefenseReconcilerResponseSchema.parse(rawPayload);
      },
    );

    const validCandidateIds = new Set(candidates.map((candidate) => candidate.id));
    const seenRebuttalIds = new Set<string>();
    const filteredRebuttals = reconcilerOutcome.data.rebuttals.filter((rebuttal) => {
      if (!validCandidateIds.has(rebuttal.candidateId) || seenRebuttalIds.has(rebuttal.candidateId)) {
        return false;
      }
      seenRebuttalIds.add(rebuttal.candidateId);
      return true;
    });

    return {
      candidates,
      rebuttals: filteredRebuttals,
      providerUsed: provider,
      modelUsed,
      defenseReconcilerUsed: filteredRebuttals.length > 0,
    };
  } catch {
    // Graceful degradation: transient Role 2 failure must never break Role 1 extraction
    return {
      candidates,
      rebuttals: [],
      providerUsed: provider,
      modelUsed,
      defenseReconcilerUsed: false,
    };
  }
}
