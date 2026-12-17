import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  apiCandidates,
  candidateRows,
  chooseFilter,
  filterSheet,
  filtersButton,
  loadFailedAlert,
  optionsFailedAlert,
  problem,
  searchBox,
  text,
  TOO_SHORT_HINT,
} from '../support/candidate-list';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
  expectNoWallClock,
} from './screens';

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function freezeClock(page: Page) {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function openList(page: Page, isMobile: boolean, path = '/candidates') {
  await openHydrated(page, path);
  await expect(candidateRows(page, isMobile).first()).toBeVisible();
}

const shotName = (
  testInfo: TestInfo,
  prefix: string,
  theme: 'light' | 'dark',
) => `${prefix}-${viewportOf(testInfo)}-${theme}.png`;

const LIST_ROLES = [
  { user: 'admin@demo', role: 'admin' },
  { user: 'head.recruiter.gambling@demo', role: 'head-recruiter' },
  { user: 'recruiter1.gambling@demo', role: 'recruiter' },
  { user: 'vasyl.tl@demo', role: 'team-lead' },
  { user: 'head.hr@demo', role: 'head-hr' },
  { user: 'hr@demo', role: 'hr' },
] as const satisfies readonly { user: E2EUser; role: string }[];

for (const { user, role } of LIST_ROLES) {
  test.describe(user, () => {
    test.use({ storageState: sessionFile(user) });

    test(`captures «Кандидати» as ${user} [SHOT-01..03, STORY-CAND-04-1]`, async ({
      page,
      isMobile,
    }, testInfo) => {
      await freezeClock(page);
      await forEachTheme(page, async (theme) => {
        await openList(page, isMobile);
        await expectNoWallClock(page);
        await expect(page.locator('section[aria-busy="true"]')).toHaveCount(0);
        await checkAccessibility(page, testInfo);
        await captureScreen(
          page,
          testInfo,
          shotName(testInfo, `60-${role}-candidates-list`, theme),
          'phase-2',
        );
      });
    });
  });
}

test.describe('admin@demo states', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the loading skeleton while a filtered page is read [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/v1/candidates?*', async (route) => {
        await held;
        await route.fallback();
      });
      await chooseFilter(
        page,
        isMobile,
        text.filterStage,
        messages.candidates.stages.NEW,
      );
      await expect(candidateRows(page, isMobile)).toHaveCount(0);
      await expect(
        page.locator('[data-slot="skeleton"]:visible').first(),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '61-admin-candidates-loading', theme),
        'phase-2',
      );
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });

  test('captures the empty scope with no candidates at all [SHOT-01..03]', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/v1/candidates?*', (route) =>
      route.fulfill({ json: { items: [], nextCursor: null } }),
    );
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, '/candidates');
      await expect(page.getByText(text.empty.title)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '61-admin-candidates-empty-scope', theme),
        'phase-2',
      );
    });
  });

  test('captures the filtered empty state [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile, '/candidates?stage=OFFER');
      await searchBox(page).fill('яяяяяя');
      await expect(page.getByText(text.filteredEmpty.title)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '62-admin-candidates-filtered-empty', theme),
        'phase-2',
      );
    });
  });

  test('captures the list narrowed to the talent pool [SHOT-01..03, STORY-CAND-03-2]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile, '/candidates?pool=1');
      const pool = await apiCandidates(page, 'poolOnly=true');
      await expect(candidateRows(page, isMobile)).toHaveCount(pool.length);
      if (isMobile) await expect(filtersButton(page)).toHaveText(/\(1\)/);
      else await expect(page.getByLabel(text.filterPool)).toBeChecked();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '68-admin-candidates-pool-only', theme),
        'phase-2',
      );
    });
  });

  test('captures the rate limit and the load error [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      await page.route('**/api/v1/candidates/search', (route) =>
        route.fulfill({
          ...problem(429, 'RATE_LIMITED'),
          headers: { 'retry-after': '30' },
        }),
      );
      await searchBox(page).fill('Мельник');
      await expect(page.getByText(text.rateLimited.title)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '63-admin-candidates-rate-limited', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });

      await openList(page, isMobile);
      await page.route('**/api/v1/candidates?*', (route) =>
        route.fulfill(problem(422, 'VALIDATION_ERROR')),
      );
      await chooseFilter(
        page,
        isMobile,
        text.filterStage,
        messages.candidates.stages.NEW,
      );
      await expect(loadFailedAlert(page)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '63-admin-candidates-error', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });

  test('captures the failed filter options [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      await page.route('**/api/v1/candidates/filter-options', (route) =>
        route.fulfill(problem(422, 'VALIDATION_ERROR')),
      );
      await searchBox(page).fill('Мельник');
      await expect(optionsFailedAlert(page)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '63-admin-candidates-options-error', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });

  test('captures the too-short search [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      await searchBox(page).fill('Ме');
      await expect(page.getByText(TOO_SHORT_HINT)).toBeVisible();
      await expect(page.getByText(text.searchBlocked.title)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '64-admin-candidates-search-too-short', theme),
        'phase-2',
      );
    });
  });

  test('captures the pager with more rows to load [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      const all = await apiCandidates(page, 'stage=NEW');
      await page.route('**/api/v1/candidates?*', (route) =>
        route.fulfill({
          json: { items: all.slice(0, 2), nextCursor: 'sealed-shot-cursor' },
        }),
      );
      await chooseFilter(
        page,
        isMobile,
        text.filterStage,
        messages.candidates.stages.NEW,
      );
      await expect(
        page.getByRole('button', { name: text.loadMore }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '65-admin-candidates-pager', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });

  test('captures the pager with 21 rows loaded [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      const all = await apiCandidates(page);
      expect(all.length).toBeGreaterThan(21);
      await page.route('**/api/v1/candidates?*', (route) =>
        route.fulfill({
          json: { items: all.slice(0, 21), nextCursor: 'sealed-shot-cursor' },
        }),
      );
      await chooseFilter(
        page,
        isMobile,
        text.filterSource,
        messages.candidates.sources.LINKEDIN,
      );
      await expect(candidateRows(page, isMobile)).toHaveCount(21);
      await expect(
        page.getByRole('status').filter({ hasText: /21/ }),
      ).toHaveText('Показано: 21 кандидат');
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '65-admin-candidates-pager-21', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });

  test('captures the phone filter sheet and the button with active filters [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    test.skip(!isMobile, 'The sheet exists on phones only');
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile, '/candidates?stage=OFFER&source=LINKEDIN');
      await expect(
        page.getByRole('button', { name: `${text.filtersButton} (2)` }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '66-admin-candidates-filters-applied', theme),
        'phase-2',
      );
      await filtersButton(page).click();
      await expect(filterSheet(page)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '66-admin-candidates-filter-sheet-active', theme),
        'phase-2',
      );
      await page.keyboard.press('Escape');
      await expect(filterSheet(page)).toBeHidden();
    });
  });

  test('captures the phone filter sheet [SHOT-01..03]', async ({
    page,
    isMobile,
  }, testInfo) => {
    test.skip(!isMobile, 'The sheet exists on phones only');
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      await filtersButton(page).click();
      await expect(filterSheet(page)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '66-admin-candidates-filter-sheet', theme),
        'phase-2',
      );
      await page.keyboard.press('Escape');
      await expect(filterSheet(page)).toBeHidden();
    });
  });

  test('captures the view closed after a client read is answered with 404 [SHOT-01..03, denial]', async ({
    page,
    isMobile,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      await openList(page, isMobile);
      await expect(page.locator('section[aria-busy="true"]')).toHaveCount(0);
      await page.route('**/api/v1/candidates?*', (route) =>
        route.fulfill(problem(404, 'NOT_FOUND')),
      );
      await chooseFilter(
        page,
        isMobile,
        text.filterStage,
        messages.candidates.stages.NEW,
      );
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: messages.errors.notFoundTitle,
        }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '67-admin-candidates-closed', theme),
        'phase-2',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });
  });
});

test.describe('finance@demo', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('captures the real 404 for «Кандидати» [SHOT-01..03, VIS-02]', async ({
    page,
  }, testInfo) => {
    await freezeClock(page);
    await forEachTheme(page, async (theme) => {
      const response = await page.goto('/candidates');
      expect(response?.status()).toBe(404);
      await expect(
        page.getByRole('heading', { name: messages.errors.notFoundTitle }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        shotName(testInfo, '67-finance-candidates-not-found', theme),
        'phase-2',
      );
    });
  });
});
