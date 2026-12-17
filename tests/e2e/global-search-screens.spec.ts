import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import {
  holdPaletteChunk,
  loadFailed,
  openPalette,
  palette,
  paletteInput,
  searchFor,
  searchTrigger,
  text,
} from '../support/global-search';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const shotName = (testInfo: TestInfo, name: string, theme: 'light' | 'dark') =>
  `69-head-recruiter-search-${name}-${viewportOf(testInfo)}-${theme}.png`;

async function capture(
  page: Page,
  testInfo: TestInfo,
  name: string,
  theme: 'light' | 'dark',
) {
  await checkAccessibility(page, testInfo);
  await captureScreen(
    page,
    testInfo,
    shotName(testInfo, name, theme),
    'phase-2',
    {
      deviceViewport: true,
      keepFocus: true,
    },
  );
}

async function prepare(page: Page) {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

test('captures the candidate results [SHOT-01..03, STORY-UI-03-1]', async ({
  page,
  isMobile,
}, testInfo) => {
  await prepare(page);
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'бондаренко');
    await expect(palette(page).getByRole('option')).toHaveCount(1);
    await capture(page, testInfo, 'results', theme);
  });
});

test('captures the vacancy results [SHOT-01..03, STORY-UI-03-1]', async ({
  page,
  isMobile,
}, testInfo) => {
  await prepare(page);
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'Медіабаєр');
    await expect(
      palette(page).getByRole('group', { name: text.vacancies }),
    ).toBeVisible();
    await capture(page, testInfo, 'vacancies', theme);
  });
});

test('captures the hint, the empty result and the retry message [SHOT-01..03, STORY-UI-03-1]', async ({
  page,
  isMobile,
}, testInfo) => {
  await prepare(page);
  await forEachTheme(page, async (theme) => {
    if (theme === 'dark') return;
    await openHydrated(page, '/candidates');
    await openPalette(page, isMobile);
    await searchFor(page, 'бо');
    await expect(palette(page).getByText(text.hint)).toBeVisible();
    await capture(page, testInfo, 'hint', theme);
    await searchFor(page, 'цццццццц');
    await expect(palette(page).getByText(text.empty)).toBeVisible();
    await capture(page, testInfo, 'empty', theme);
    await page.route('**/api/v1/search', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'Too Many Requests',
          status: 429,
          code: 'RATE_LIMITED',
        }),
      }),
    );
    await searchFor(page, 'бондаренко');
    await expect(palette(page).getByText(text.rateLimited)).toBeVisible();
    await expect(paletteInput(page)).toBeVisible();
    await capture(page, testInfo, 'rate-limited', theme);
  });
});

test('captures the pending trigger and the load failure [SHOT-01..03, STORY-UI-03-1]', async ({
  page,
}, testInfo) => {
  await prepare(page);
  await forEachTheme(page, async (theme) => {
    await openHydrated(page, '/candidates');
    const chunk = await holdPaletteChunk(page);
    await searchTrigger(page).click();
    await expect(searchTrigger(page)).toHaveAttribute('aria-busy', 'true');
    await capture(page, testInfo, 'pending', theme);
    chunk.fail();
    await expect(loadFailed(page).getByRole('alert')).toHaveText(text.error);
    await capture(page, testInfo, 'load-failed', theme);
    await chunk.restore();
  });
});
