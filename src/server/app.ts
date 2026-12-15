import { Hono } from 'hono';
import type { HealthResponse } from '../engine/types';

const app = new Hono();

app.get('/api/health', (c) => {
  const payload: HealthResponse = {
    status: 'ok',
    hasServerApiKey: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    defaultModel: process.env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5',
    engineVersion: '1.0.0',
  };
  return c.json(payload);
});

export default app;
