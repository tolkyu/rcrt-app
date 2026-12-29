import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { waitForHydration } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = messages.dashboard;
const KPI_URL = '**/api/v1/dashboard/kpi';
const COUNTS = {
  candidates: 128,
  openVacancies: 14,
  interviews: 9,
  startedThisMonth: 3,
};

const shot = (testInfo: TestInfo, name: string, theme: 'light' | 'dark') =>
  `109-head-recruiter-home-${name}-${viewportOf(testInfo)}-${theme}.png`;

const tile = (page: Page, label: string) =>
  page
    .getByRole('list', { name: t.kpiLabel })
    .getByRole('listitem')
    .filter({ hasText: label });

test.describe('head recruiter', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('«Головна» shows the four tiles with whole numbers, two of them link to the lists, and the start page is unchanged [UI-01, D155, D145]', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/vacancies$/);
    await page.goto('/home');
    await expect(
      page.getByRole('heading', { level: 1, name: t.title }),
    ).toBeVisible();
    const list = page.getByRole('list', { name: t.kpiLabel });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    for (const label of Object.values(t.tiles))
      await expect(tile(page, label)).toHaveText(
        new RegExp(`${label}\\s*\\d+$`),
      );
    await expect(
      tile(page, t.tiles.openVacancies).getByRole('link'),
    ).toHaveAttribute('href', '/vacancies?status=OPEN');
    await expect(
      tile(page, t.tiles.interviews).getByRole('link'),
    ).toHaveAttribute('href', '/candidates?stage=TL_INTERVIEW');
    await expect(tile(page, t.tiles.candidates).getByRole('link')).toHaveCount(
      0,
    );
    await expect(
      tile(page, t.tiles.startedThisMonth).getByRole('link'),
    ).toHaveCount(0);
    await expect(page.getByText(/середній час найму/i)).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('a tile link opens its list [UI-01]', async ({ page }) => {
    await page.goto('/home');
    await tile(page, t.tiles.openVacancies).getByRole('link').click();
    await expect(page).toHaveURL(/\/vacancies\?status=OPEN$/);
  });

  test('the row shows a skeleton while the counts load and keeps the page header [UI-01]', async ({
    page,
  }) => {
    await page.route(KPI_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.fulfill({ json: COUNTS });
    });
    await page.goto('/home');
    await expect(
      page.getByRole('heading', { level: 1, name: t.title }),
    ).toBeVisible();
    await expect(
      page.getByRole('list', { name: t.kpiLabel }).getByRole('listitem'),
    ).toHaveCount(4);
  });

  test('screens: tiles and the row error with a retry that only reloads the row [UI-01, D155]', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(KPI_URL, (route) => route.fulfill({ json: COUNTS }));
    await forEachTheme(page, async (theme) => {
      await page.goto('/home');
      await expect(tile(page, t.tiles.candidates)).toContainText('128');
      await expect(tile(page, t.tiles.startedThisMonth)).toContainText('3');
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        shot(testInfo, 'kpi', theme),
        'phase-2',
      );
    });
    let failing = true;
    await page.route(KPI_URL, (route) =>
      failing
        ? route.fulfill({ status: 500, json: { code: 'INTERNAL' } })
        : route.fulfill({ json: COUNTS }),
    );
    await forEachTheme(page, async (theme) => {
      failing = true;
      await page.goto('/home');
      const retry = page.getByRole('button', { name: messages.common.retry });
      await expect(retry).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByRole('heading', { level: 1, name: t.title }),
      ).toBeVisible();
      if (theme === 'light')
        await captureScreen(
          page,
          testInfo,
          shot(testInfo, 'kpi-error', theme),
          'phase-2',
        );
      await waitForHydration(page);
      failing = false;
      await retry.click();
      await expect(tile(page, t.tiles.openVacancies)).toContainText('14');
    });
  });
});

test.describe('finance', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('«Головна» is not found for Finance and the shell stays [D145]', async ({
    page,
  }) => {
    await page.goto('/home');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    await expect(page.getByRole('list', { name: t.kpiLabel })).toHaveCount(0);
    const response = await page.request.get('/api/v1/dashboard/kpi');
    expect(response.status()).toBe(404);
  });
});

test.describe('team lead', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('«Головна» keeps the tasks and has no KPI row for a Team Lead [D311]', async ({
    page,
  }) => {
    await page.goto('/home');
    await expect(
      page.getByRole('heading', { level: 1, name: t.title }),
    ).toBeVisible();
    await expect(page.getByRole('list', { name: t.kpiLabel })).toHaveCount(0);
    await expect(page.getByText(t.subtitle)).toHaveCount(0);
    const response = await page.request.get('/api/v1/dashboard/kpi');
    expect(response.status()).toBe(404);
  });
});

test.describe('admin', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('the Admin sees all four tiles [D155]', async ({ page }) => {
    await page.goto('/home');
    await expect(
      page.getByRole('list', { name: t.kpiLabel }).getByRole('listitem'),
    ).toHaveCount(4);
  });
});
