import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('../../', import.meta.url)),
      'server-only': fileURLToPath(
        new URL('../../node_modules/server-only/empty.js', import.meta.url),
      ),
    },
  },
  test: {
    name: 'board-perf',
    environment: 'node',
    include: ['tests/perf/application-board.test.ts'],
    globalSetup: ['tests/integration/setup.ts'],
    env: {
      APP_ENV: 'local',
      AUTH_RATE_LIMIT_SECRET: 'integration-only-rate-limit-secret-0123456789',
    },
    fileParallelism: false,
    hookTimeout: 300000,
    testTimeout: 120000,
  },
});
