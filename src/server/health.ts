import packageJson from '../../package.json';
import type { HealthResponse } from '../engine/types';
import { DEFAULT_ANTHROPIC_MODEL, DEFAULT_OPENAI_MODEL } from './llmExtractor';

/**
 * What the server is configured with: which provider keys exist (never the keys
 * themselves) and which provider and model a run uses by default. GET /api/health
 * returns it and the home page renders with it, so the two always agree.
 */
export function getHealth(env: Record<string, string | undefined> = process.env): HealthResponse {
  const hasOpenAiKey = Boolean(env.OPENAI_API_KEY?.trim());
  const hasAnthropicKey = Boolean(env.ANTHROPIC_API_KEY?.trim());
  const defaultOpenAiModel = env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  const defaultAnthropicModel = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;

  // Claude is used whenever its key is present, OpenAI otherwise (the 'auto' rule in llmExtractor.ts).
  const activeDefaultProvider: HealthResponse['activeDefaultProvider'] = hasAnthropicKey
    ? 'anthropic'
    : hasOpenAiKey
      ? 'openai'
      : 'replay';

  return {
    status: 'ok',
    hasOpenAiKey,
    hasAnthropicKey,
    hasServerApiKey: hasOpenAiKey || hasAnthropicKey,
    activeDefaultProvider,
    defaultOpenAiModel,
    defaultAnthropicModel,
    defaultModel: activeDefaultProvider === 'openai' ? defaultOpenAiModel : defaultAnthropicModel,
    engineVersion: packageJson.version,
  };
}
