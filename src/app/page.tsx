import { SAMPLE_CASES } from '@/data/sampleCases';
import { runVerificationPipeline } from '@/engine/pipeline';
import { findReplayFixture } from '@/server/replayFixtures';
import type { HealthResponse } from '@/engine/types';
import { CrossCheckWorkbench } from '@/components/CrossCheckWorkbench';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const defaultCase = SAMPLE_CASES[0];
  const replay = findReplayFixture(defaultCase.transcript1, defaultCase.transcript2);

  const initialReport = runVerificationPipeline({
    transcript1: defaultCase.transcript1,
    transcript2: defaultCase.transcript2,
    candidates: replay?.candidates ?? [],
    executionMode: 'deterministic_replay',
    providerUsed: 'replay',
    modelUsed: 'deterministic-replay-v2',
    defenseReconcilerUsed: false,
  });

  const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasAnthropicKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const defaultOpenAiModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4.1';
  const defaultAnthropicModel = process.env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5';
  const activeDefaultProvider: HealthResponse['activeDefaultProvider'] = hasOpenAiKey
    ? 'openai'
    : hasAnthropicKey
      ? 'anthropic'
      : 'replay';

  const initialHealth: HealthResponse = {
    status: 'ok',
    hasOpenAiKey,
    hasAnthropicKey,
    hasServerApiKey: hasOpenAiKey || hasAnthropicKey,
    activeDefaultProvider,
    defaultOpenAiModel,
    defaultAnthropicModel,
    defaultModel:
      activeDefaultProvider === 'anthropic' ? defaultAnthropicModel : defaultOpenAiModel,
    engineVersion: '2.0.0',
  };

  return (
    <CrossCheckWorkbench
      initialCases={SAMPLE_CASES}
      initialReport={initialReport}
      initialHealth={initialHealth}
    />
  );
}
