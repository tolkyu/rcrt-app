import { defineConfig, devices } from '@playwright/test';
import { E2E_ORIGIN, GOOGLE_E2E_ORIGIN } from './tests/support/origins';

const baseURL = E2E_ORIGIN;
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const ADMIN_MUTATION_SPECS = 'e2e/settings-*.spec.ts';
const OPEN_LIST_SPECS = [
  'e2e/candidates-create.spec.ts',
  'e2e/candidates-list.spec.ts',
  'e2e/candidates-edit.spec.ts',
  'e2e/candidates-transfer.spec.ts',
  'e2e/candidates-flag-merge.spec.ts',
  'e2e/candidates-lazy-native.spec.ts',
  'e2e/vacancies-create-draft-count.spec.ts',
  'e2e/vacancies-draft-actions.spec.ts',
  'e2e/vacancy-content-*.spec.ts',
  'e2e/vacancy-hydration.spec.ts',
  'e2e/vacancies-denial-back.spec.ts',
  'e2e/vacancy-request.spec.ts',
  'e2e/vacancy-assignment.spec.ts',
  'e2e/vacancy-status.spec.ts',
  'e2e/vacancy-priority-override.spec.ts',
  'e2e/vacancy-routing-group.spec.ts',
  'e2e/vacancy-team-screens.spec.ts',
  'e2e/vacancy-share.spec.ts',
  'e2e/vacancy-clone.spec.ts',
  'e2e/vacancy-delete.spec.ts',
  'e2e/vacancy-delete-screens.spec.ts',
  'e2e/routing-offer.spec.ts',
  'e2e/routing-reactivate.spec.ts',
  'e2e/candidates-delete.spec.ts',
  'e2e/candidates-cv.spec.ts',
  'e2e/candidates-attachments.spec.ts',
  'e2e/candidates-photo.spec.ts',
  'e2e/candidates-close.spec.ts',
  'e2e/candidates-comments.spec.ts',
  'e2e/candidates-private-notes.spec.ts',
  'e2e/home-tasks-link.spec.ts',
  'e2e/candidates-pipeline.spec.ts',
  'e2e/candidates-interview.spec.ts',
  'e2e/candidates-interview-dialogs.spec.ts',
  'e2e/candidates-late-stages.spec.ts',
  'e2e/candidate-polygraph-card.spec.ts',
  'e2e/pipeline-states-screens.spec.ts',
  'e2e/routing-chain-screens.spec.ts',
  'e2e/routing-submit-screens.spec.ts',
  'e2e/live-updates.spec.ts',
  'e2e/candidates-board.spec.ts',
  'e2e/candidates-board-interview.spec.ts',
  'e2e/calendar.spec.ts',
];

export default defineConfig({
  testDir: './tests',
  captureGitInfo: { commit: false, diff: false },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['./tests/support/private-reporter.ts']],
  use: {
    baseURL,
    trace: process.env.CI ? 'off' : 'retain-on-failure',
    launchOptions: { args: ['--disable-partial-raster'] },
  },
  webServer: [E2E_ORIGIN, GOOGLE_E2E_ORIGIN].map((origin) => ({
    command: `node node_modules/next/dist/bin/next start --port ${new URL(origin).port}`,
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    env: {
      APP_ENV: 'test',
      APP_URL: origin,
      NEXT_TELEMETRY_DISABLED: '1',
      AUTH_GOOGLE_ENABLED: String(origin === GOOGLE_E2E_ORIGIN),
    },
    timeout: 60_000,
  })),
  projects: [
    { name: 'e2e-sessions', testMatch: 'e2e/sessions.setup.ts' },
    {
      name: 'e2e-desktop',
      testMatch: 'e2e/**/*.spec.ts',
      testIgnore: [ADMIN_MUTATION_SPECS, ...OPEN_LIST_SPECS],
      dependencies: ['e2e-sessions'],
      use: { ...devices['Desktop Chrome'], viewport: DESKTOP },
    },
    {
      name: 'e2e-mobile',
      testMatch: 'e2e/**/*.spec.ts',
      testIgnore: [ADMIN_MUTATION_SPECS, ...OPEN_LIST_SPECS],
      dependencies: ['e2e-sessions'],
      use: { ...devices['Pixel 7'], viewport: MOBILE },
    },
    {
      name: 'e2e-admin-desktop',
      testMatch: ADMIN_MUTATION_SPECS,
      workers: 1,
      dependencies: ['e2e-desktop', 'e2e-mobile'],
      use: { ...devices['Desktop Chrome'], viewport: DESKTOP },
    },
    {
      name: 'e2e-admin-mobile',
      testMatch: [
        'e2e/settings-audit.spec.ts',
        'e2e/settings-users.spec.ts',
        'e2e/settings-users-virtual.spec.ts',
        'e2e/settings-invite-delegation.spec.ts',
        'e2e/settings-accessibility.spec.ts',
        'e2e/settings-application-open-work.spec.ts',
        'e2e/settings-states.spec.ts',
        'e2e/settings-audit-states.spec.ts',
        'e2e/settings-audit-detail.spec.ts',
        'e2e/settings-polygraph-places.spec.ts',
        'e2e/settings-polygraph-open-work.spec.ts',
      ],
      workers: 1,
      dependencies: ['e2e-admin-desktop'],
      use: { ...devices['Pixel 7'], viewport: MOBILE },
    },
    {
      name: 'e2e-request-desktop',
      testMatch: OPEN_LIST_SPECS,
      workers: 1,
      dependencies: ['e2e-admin-mobile'],
      use: { ...devices['Desktop Chrome'], viewport: DESKTOP },
    },
    {
      name: 'e2e-request-mobile',
      testMatch: OPEN_LIST_SPECS,
      workers: 1,
      dependencies: ['e2e-request-desktop'],
      use: { ...devices['Pixel 7'], viewport: MOBILE },
    },
    ...(['desktop', 'mobile'] as const).flatMap((viewport) =>
      (['light', 'dark'] as const).map((theme) => ({
        name: `screens-foundation-${viewport}-${theme}`,
        testMatch: 'screens/**/*.spec.ts',
        use: {
          ...devices[viewport === 'desktop' ? 'Desktop Chrome' : 'Pixel 7'],
          viewport:
            viewport === 'desktop'
              ? { width: 1440, height: 900 }
              : { width: 390, height: 844 },
          colorScheme: theme,
          reducedMotion: 'reduce' as const,
        },
      })),
    ),
  ],
});
