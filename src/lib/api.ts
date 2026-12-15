import type {
  AnalysisReport,
  AnalyzeRequest,
  HealthResponse,
  ParsedFileResponse,
  SampleCase,
} from '@/engine/types';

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
 * Runs the 4-stage neuro-symbolic contradiction detection pipeline on two transcripts.
 * Optional session-only API keys are forwarded via dedicated request headers and never persisted.
 */
export async function analyzeDepositions(
  payload: AnalyzePayload,
  apiKeys?: ApiKeysOptions,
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
  });

  return parseJsonResponse<AnalysisReport>(
    response,
    'Deposition analysis failed. Please check your transcripts or engine settings.',
  );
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
