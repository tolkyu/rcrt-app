import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { candidateRows, searchBox, text } from '../support/candidate-list';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { captureScreen, forEachTheme, viewportOf } from './screens';

test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function freezeClock(page: Page) {
  await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

/** D125: one dark capture per new screen, desktop only; mobile only in light. */
const shouldCapture = (testInfo: TestInfo, theme: 'light' | 'dark') =>
  theme === 'light' || viewportOf(testInfo) === 'desktop';

const LIST_ROLES = [
  { user: 'admin@demo', role: 'admin', themes: 'both' },
  { user: 'vasyl.tl@demo', role: 'team-lead', themes: 'light' },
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

  test('captures the filtered empty state, the error and the rate limit [SHOT-01..03]', async ({
    page,
  }, testInfo) => {
    await freezeClock(page);
    const viewport = viewportOf(testInfo);
    await forEachTheme(page, async (theme) => {
      if (theme === 'dark') return;
      await openHydrated(page, '/candidates?stage=OFFER');
      await searchBox(page).fill('яяяяяя');
      await expect(page.getByText(messages.common.filters.empty)).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `61-admin-candidates-filtered-empty-${viewport}-${theme}.png`,
        'phase-2',
      );

      await page.route('**/api/v1/candidates/search', (route) =>
        route.fulfill({
          status: 429,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'RATE_LIMITED' }),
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
      await page.route('**/api/v1/candidates/search', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'INTERNAL' }),
        }),
      );
      await searchBox(page).fill('Мельник');
      await expect(
        page.getByRole('button', { name: messages.common.retry }),
      ).toBeVisible({ timeout: 15_000 });
      await captureScreen(
        page,
        testInfo,
        `61-admin-candidates-error-${viewport}-${theme}.png`,
        'phase-2',
      );
    });
  });
});
