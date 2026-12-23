import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { E2E_ORIGIN } from '../support/origins';

export default defineConfig({
  testDir: '.',
  captureGitInfo: { commit: false, diff: false },
  projects: [
    {
      name: 'runtime',
      testMatch: ['foundation.spec.ts', 'vacancy-forms.spec.ts'],
    },
    {
      name: 'board-desktop',
      testMatch: 'pipeline-screens.spec.ts',
      grep: / desktop board /,
    },
  ],
  workers: 1,
  retries: 0,
  timeout: 240_000,
  reporter: fileURLToPath(
    new URL('../support/private-reporter.ts', import.meta.url),
  ),
  outputDir: './results/traces',
  use: { baseURL: E2E_ORIGIN, trace: 'off' },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'node node_modules/next/dist/bin/next start --port 3100',
    url: `${E2E_ORIGIN}/api/health`,
    reuseExistingServer: false,
    env: {
      APP_ENV: 'test',
      APP_URL: E2E_ORIGIN,
      NEXT_TELEMETRY_DISABLED: '1',
      AUTH_GOOGLE_ENABLED: 'false',
    },
    timeout: 60_000,
  },
});
