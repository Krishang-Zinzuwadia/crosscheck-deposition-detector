import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';
import { GET as healthGet } from '@/app/api/health/route';
import { DEFAULT_ANTHROPIC_MODEL, DEFAULT_OPENAI_MODEL } from '@/server/llmExtractor';
import { getHealth } from '@/server/health';

describe('getHealth (shared by GET /api/health and the home page)', () => {
  it('reports the package version and replay mode when no key is configured', () => {
    expect(getHealth({})).toEqual({
      status: 'ok',
      hasOpenAiKey: false,
      hasAnthropicKey: false,
      hasServerApiKey: false,
      activeDefaultProvider: 'replay',
      defaultOpenAiModel: DEFAULT_OPENAI_MODEL,
      defaultAnthropicModel: DEFAULT_ANTHROPIC_MODEL,
      defaultModel: DEFAULT_ANTHROPIC_MODEL,
      engineVersion: packageJson.version,
    });
  });

  it('prefers Claude whenever its key is set, and ignores blank values', () => {
    const both = getHealth({ ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o', ANTHROPIC_MODEL: ' claude-sonnet-5-5 ' });
    expect(both.activeDefaultProvider).toBe('anthropic');
    expect(both.defaultModel).toBe('claude-sonnet-5-5');

    const openAiOnly = getHealth({ ANTHROPIC_API_KEY: '   ', OPENAI_API_KEY: 'o', OPENAI_MODEL: 'gpt-4.1' });
    expect(openAiOnly.hasAnthropicKey).toBe(false);
    expect(openAiOnly.activeDefaultProvider).toBe('openai');
    expect(openAiOnly.defaultModel).toBe('gpt-4.1');
  });

  it('is exactly what GET /api/health returns', async () => {
    const response = await healthGet();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(getHealth());
  });
});
