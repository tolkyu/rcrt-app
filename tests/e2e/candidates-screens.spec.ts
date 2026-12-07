import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  apiCandidates,
  candidateRows,
  problem,
  searchBox,
  stageFilter,
  text,
} from '../support/candidate-list';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption } from '../support/select';
import { captureScreen, forEachTheme, viewportOf } from './screens';

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function freezeClock(page: Page) {
  await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

const shouldCapture = (testInfo: TestInfo, theme: 'light' | 'dark') =>
  theme === 'light' || viewportOf(testInfo) === 'desktop';

const LIST_ROLES = [
  { user: 'admin@demo', role: 'admin', themes: 'both' },
  { user: 'vasyl.tl@demo', role: 'team-lead', themes: 'light' },
  { user: 'hr@demo', role: 'hr', themes: 'light' },
] as const;

for (const { user, role, themes } of LIST_ROLES) {
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test(`captures «Кандидати» as ${user} [SHOT-01..03, STORY-CAND-04-1]`, async ({
      page,
      isMobile,
    }, testInfo) => {
      await freezeClock(page);
      await forEachTheme(page, async (theme) => {
        if (themes === 'light' && theme === 'dark') return;
        await openHydrated(page, '/candidates');
        await expect(candidateRows(page, isMobile).first()).toBeVisible();
        await checkAccessibility(page, testInfo);
        if (!shouldCapture(testInfo, theme)) return;
        await captureScreen(
          page,
          testInfo,
          `60-${role}-candidates-list-${viewportOf(testInfo)}-${theme}.png`,
          'phase-2',
        );
      });
    });
  });
}

test.describe('admin@demo states', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the filtered empty state, the rate limit and the error [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      if (theme === 'dark' && isMobile) return;
      await openHydrated(page, '/candidates?stage=OFFER');
      await searchBox(page).fill('яяяяяя');
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `61-admin-candidates-filtered-empty-${viewport}-${theme}.png`,
        'phase-2',
      );
      if (theme === 'dark') return;

      await page.route('**/api/v1/candidates/search', (route) =>
        route.fulfill({
          ...problem(429, 'RATE_LIMITED'),
          headers: { 'retry-after': '30' },
        }),
      );
      await searchBox(page).fill('Мельник');
      await expect(page.getByText(text.rateLimited)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `61-admin-candidates-rate-limited-${viewport}-${theme}.png`,
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });

      await openHydrated(page, '/candidates');
      await page.route('**/api/v1/candidates?*', (route) =>
        route.fulfill(problem(422, 'VALIDATION_ERROR')),
      );
      await chooseOption(
        page,
        stageFilter(page),
        messages.candidates.stages.NEW,
      );
      await expect(
        page.getByRole('button', { name: messages.common.retry }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `61-admin-candidates-error-${viewport}-${theme}.png`,
        'phase-2',
      );
    });
  });

  test('captures the too-short search and the pager with more rows to load [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await openHydrated(page, '/candidates');
    await expect(candidateRows(page, isMobile).first()).toBeVisible();
    await searchBox(page).fill('Ме');
    await expect(page.getByText(text.searchTooShort)).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `62-admin-candidates-search-too-short-${viewport}-light.png`,
      'phase-2',
    );
    await searchBox(page).fill('');
    const all = await apiCandidates(page, 'stage=NEW');
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill({
        json: { items: all.slice(0, 2), nextCursor: 'sealed-shot-cursor' },
      }),
    );
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    await expect(
      page.getByRole('button', { name: text.loadMore }),
    ).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `62-admin-candidates-pager-${viewport}-light.png`,
      'phase-2',
    );
  });

  test('captures the view closed after a client read is answered with 404 [SHOT-01..03, denial]', async ({
    page,
  }, testInfo) => {
    await freezeClock(page);
    await openHydrated(page, '/candidates');
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill(problem(404, 'NOT_FOUND')),
    );
    await chooseOption(page, stageFilter(page), messages.candidates.stages.NEW);
    await expect(page.getByText(messages.errors.notFoundTitle)).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `63-admin-candidates-closed-${viewportOf(testInfo)}-light.png`,
      'phase-2',
    );
  });
});

test.describe('finance@demo', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('captures the real 404 for «Кандидати» [SHOT-01..03, VIS-02]', async ({
    page,
  }, testInfo) => {
    await freezeClock(page);
    const response = await page.goto('/candidates');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { name: messages.errors.notFoundTitle }),
    ).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `63-finance-candidates-not-found-${viewportOf(testInfo)}-light.png`,
      'phase-2',
    );
  });
});
