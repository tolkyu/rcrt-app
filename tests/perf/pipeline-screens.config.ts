import { defineConfig } from '@playwright/test';
import runtimeConfig from './playwright.config';

export default defineConfig({
  ...runtimeConfig,
  projects: [{ name: 'screens', testMatch: 'pipeline-screens.spec.ts' }],
  outputDir: './results/screens-traces',
});
