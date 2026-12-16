import type {
  AnalysisReport,
  AnalyzeRequest,
  HealthResponse,
  ParsedFileResponse,
  SampleCase,
} from '@/engine/types';
import { LIMIT_PHRASE } from '@/lib/limits';

export interface ApiKeysOptions {
  openAiKey?: string;
  anthropicKey?: string;
}

export type AnalyzePayload = Omit<
  AnalyzeRequest,
  'mode' | 'provider' | 'enableDefenseReconciler'
> &
  Partial<Pick<AnalyzeRequest, 'mode' | 'provider' | 'enableDefenseReconciler'>>;

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RawErrorBody {
  error?: string;
  message?: string;
  code?: string;
  details?: unknown;
}

async function parseJsonResponse<T>(response: Response, fallbackMessage: string): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    let message = fallbackMessage;
    let code = `HTTP_${response.status}`;
    let details: unknown;

    if (isJson) {
      try {
        const body = (await response.json()) as RawErrorBody;
        if (typeof body.error === 'string' && body.error.trim().length > 0) {
          message = body.error;
        } else if (typeof body.message === 'string' && body.message.trim().length > 0) {
          message = body.message;
        }
        if (typeof body.code === 'string' && body.code.trim().length > 0) {
          code = body.code;
        }
        details = body.details;
      } catch {
        // Fallback to HTTP status text if body is malformed JSON
        message = response.statusText || fallbackMessage;
      }
    } else {
      try {
        const text = (await response.text()).trim();
        if (text.length > 0) {
          message = text.slice(0, 300);
        }
      } catch {
        message = response.statusText || fallbackMessage;
      }
    }

    throw new ApiClientError(message, response.status, code, details);
  }

  return (await response.json()) as T;
}

/**
 * Fetches server engine health, configured LLM providers, and default models.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  return parseJsonResponse<HealthResponse>(
    response,
    'Unable to reach CrossCheck engine health endpoint.',
  );
}

/**
 * Fetches the 5 built-in legal benchmark deposition cases.
 */
export async function fetchCases(): Promise<SampleCase[]> {
  const response = await fetch('/api/cases', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  const data = await parseJsonResponse<SampleCase[] | { cases: SampleCase[] }>(
    response,
    'Unable to load benchmark deposition cases.',
  );

  return Array.isArray(data) ? data : data.cases;
}

/**
 * Compares two depositions. Optional session-only API keys are forwarded via
 * dedicated request headers and never persisted.
 */
export async function analyzeDepositions(
  payload: AnalyzePayload,
  apiKeys?: ApiKeysOptions,
  signal?: AbortSignal,
): Promise<AnalysisReport> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const trimmedOpenAi = apiKeys?.openAiKey?.trim();
  if (trimmedOpenAi) {
    headers['x-openai-api-key'] = trimmedOpenAi;
  }

  const trimmedAnthropic = apiKeys?.anthropicKey?.trim();
  if (trimmedAnthropic) {
    headers['x-anthropic-api-key'] = trimmedAnthropic;
  }

  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  return parseJsonResponse<AnalysisReport>(
    response,
    'The comparison could not be completed. Please try again.',
  );
}

export interface DisplayError {
  message: string;
  /** One plain sentence on what to do next, when there is something useful to say. */
  hint: string | null;
  /** True when entering or changing an API key would help. */
  keyRelated: boolean;
}

/** Turns any thrown value into text a reader can act on, keeping the API's own message. */
export function describeError(err: unknown): DisplayError {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case 'INVALID_API_KEY':
        return { message: err.message, hint: 'Check the API key, or enter a different one.', keyRelated: true };
      case 'MISSING_API_KEY':
        // The server's own message for this names settings files; say it plainly instead.
        return {
          message: 'CrossCheck has no AI key to use for this comparison.',
          hint: 'Enter an Anthropic or OpenAI key for this session, or ask whoever set up CrossCheck to add one.',
          keyRelated: true,
        };
      case 'QUOTA_EXCEEDED':
        return { message: err.message, hint: 'The AI account has run out of credit. Add credit or use a different key.', keyRelated: true };
      case 'RATE_LIMITED':
        return { message: err.message, hint: 'Wait a minute, then compare again.', keyRelated: false };
      case 'TRUNCATED':
        return { message: err.message, hint: 'Try shorter excerpts, for example the relevant pages only.', keyRelated: false };
      case 'VALIDATION_ERROR':
        return { message: `Each deposition needs at least 20 characters, and can be ${LIMIT_PHRASE}.`, hint: null, keyRelated: false };
      default:
        return { message: err.message, hint: null, keyRelated: false };
    }
  }
  if (err instanceof TypeError) {
    return {
      message: 'CrossCheck could not reach its server.',
      hint: 'Check that the app is still running, then try again.',
      keyRelated: false,
    };
  }
  return {
    message: err instanceof Error ? err.message : 'Something went wrong.',
    hint: null,
    keyRelated: false,
  };
}

/**
 * Uploads a .txt, .docx, or .pdf transcript file to `/api/parse-file` and returns extracted text.
 */
export async function uploadTranscriptFile(file: File): Promise<ParsedFileResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('/api/parse-file', {
    method: 'POST',
    body: formData,
  });

  return parseJsonResponse<ParsedFileResponse>(
    response,
    `Unable to parse transcript file "${file.name}".`,
  );
}
