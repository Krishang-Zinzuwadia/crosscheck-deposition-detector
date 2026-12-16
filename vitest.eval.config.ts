import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Eval harness only (`npm run eval`). `npm test` uses vitest.config.ts, which never includes eval/.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['eval/**/*.eval.ts'],
    // Live runs make real LLM calls; the harness enforces its own concurrency.
    testTimeout: 6 * 60 * 60 * 1000,
    fileParallelism: false,
    // Print progress and the summary straight to the terminal.
    disableConsoleIntercept: true,
  },
});
