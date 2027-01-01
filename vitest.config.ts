import { configDefaults, defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const fileEnv = loadEnv('test', process.cwd(), 'TEST_DATABASE_');
const databaseTestEnv = Object.fromEntries(
  ['TEST_DATABASE_URL', 'TEST_DATABASE_RUNTIME_URL'].flatMap((name) => {
    const value = process.env[name] ?? fileEnv[name];
    return value ? [[name, value]] : [];
  }),
);

const candidateDomTests = [
  'access',
  'candidate-edit-refresh',
  'card-entry',
  'checkbox',
  'cells-render',
  'feedback-controls',
  'filters-render',
  'list-layout',
  'list-skeleton',
  'list-virtualization',
  'navigation',
  'search-input',
  'view',
  'view-generation',
  'page-tree',
].map((name) => `tests/unit/candidates/${name}.test.ts`);
const searchDomTests = [
  'tests/unit/shell/global-search-lifetime.test.ts',
  'tests/unit/shell/global-search-chunk.test.ts',
  'tests/unit/shell/global-search-loading.test.ts',
];

const dashboardDomTests = [
  'tests/unit/dashboard/kpi-row.test.ts',
  'tests/unit/dashboard/home-loading.test.ts',
  'tests/unit/dashboard/my-tasks.test.ts',
  'tests/unit/dashboard/polygraph-queue.test.ts',
];
const boardDomTests = [
  'tests/unit/board/board-actions-chunk.test.ts',
  'tests/unit/board/board-actions-lost-access.test.ts',
  'tests/unit/board/board-column.test.ts',
  'tests/unit/board/board-view-access.test.ts',
  'tests/unit/board/board-data.test.ts',
  'tests/unit/board/board-dnd.test.ts',
  'tests/unit/board/polygraph-cancellation.test.ts',
  'tests/unit/board/polygraph-cancellation-chunk.test.ts',
  'tests/unit/board/board-view-cancellation.test.ts',
  'tests/unit/board/board-first-day.test.ts',
];

const calendarDomTests = [
  'tests/unit/calendar/calendar-view.test.ts',
  'tests/unit/calendar/calendar-grid.test.ts',
  'tests/unit/calendar/calendar-access.test.ts',
];

const inviteDomTests = [
  'tests/unit/invitations/invitation-actions.test.ts',
  'tests/unit/invitations/invite-team-dialog.test.ts',
  'tests/unit/invitations/user-invite-right.test.ts',
  'tests/unit/invitations/revocation-gate.test.ts',
  'tests/unit/invitations/invitations-view.test.ts',
];

const statisticsDomTests = ['tests/unit/statistics/view.test.ts'];

const bonusDomTests = [
  'tests/unit/bonus/payout-view.test.ts',
  'tests/unit/bonus/positions-view.test.ts',
  'tests/unit/bonus/dialog-chunk.test.ts',
  'tests/unit/bonus/vacancy-bonus-view.test.ts',
  'tests/unit/bonus/vacancy-bonus-placeholder.test.ts',
  'tests/unit/bonus/requests-view.test.ts',
];

const vacancyDomTests = [
  'tests/unit/vacancies/applications-list.test.ts',
  'tests/unit/vacancies/candidates-presentation.test.ts',
  'tests/unit/vacancies/candidates-section.test.ts',
  'tests/unit/vacancies/clone-suggestions.test.ts',
  'tests/unit/vacancies/history-section.test.ts',
  'tests/unit/vacancies/history-chunk.test.ts',
  'tests/unit/vacancies/pool-picker.test.ts',
  'tests/unit/vacancies/pool-chunk.test.ts',
  'tests/unit/applications/add-to-vacancy-dialog.test.ts',
  'tests/unit/vacancy-delete/dialog.test.ts',
];

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
      'server-only': fileURLToPath(
        new URL('./node_modules/server-only/empty.js', import.meta.url),
      ),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
          exclude: [
            ...configDefaults.exclude,
            'tests/unit/candidates/card/**',
            ...candidateDomTests,
            ...vacancyDomTests,
            ...searchDomTests,
            ...dashboardDomTests,
            ...boardDomTests,
            ...calendarDomTests,
            ...inviteDomTests,
            ...bonusDomTests,
            ...statisticsDomTests,
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-card',
          environment: 'jsdom',
          include: ['tests/unit/candidates/card/*.test.ts'],
          setupFiles: ['tests/unit/dom-setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-candidates-dom',
          environment: 'jsdom',
          include: [
            ...candidateDomTests,
            ...vacancyDomTests,
            ...searchDomTests,
            ...dashboardDomTests,
            ...boardDomTests,
            ...calendarDomTests,
            ...inviteDomTests,
            ...bonusDomTests,
            ...statisticsDomTests,
          ],
          setupFiles: ['tests/unit/dom-setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-vacancy-dom',
          environment: 'jsdom',
          include: vacancyDomTests,
          setupFiles: ['tests/unit/dom-setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['tests/integration/**/*.test.ts'],
          globalSetup: ['./tests/integration/setup.ts'],
          env: {
            ...databaseTestEnv,
            APP_ENV: 'local',
            AUTH_RATE_LIMIT_SECRET:
              'integration-only-rate-limit-secret-0123456789',
          },
          fileParallelism: false,
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
