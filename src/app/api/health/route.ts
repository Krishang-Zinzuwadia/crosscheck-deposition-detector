import { NextResponse } from 'next/server';
import type { HealthResponse } from '@/engine/types';

export async function GET(): Promise<NextResponse<HealthResponse>> {
  const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasAnthropicKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const defaultOpenAiModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4.1';
  const defaultAnthropicModel = process.env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5';

  const activeDefaultProvider: HealthResponse['activeDefaultProvider'] = hasOpenAiKey
    ? 'openai'
    : hasAnthropicKey
      ? 'anthropic'
      : 'replay';

  const payload: HealthResponse = {
    status: 'ok',
    hasOpenAiKey,
    hasAnthropicKey,
    hasServerApiKey: hasOpenAiKey || hasAnthropicKey,
    activeDefaultProvider,
    defaultOpenAiModel,
    defaultAnthropicModel,
    defaultModel: activeDefaultProvider === 'anthropic' ? defaultAnthropicModel : defaultOpenAiModel,
    engineVersion: '2.0.0',
  };

  return NextResponse.json(payload);
}
