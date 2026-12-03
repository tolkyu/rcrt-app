import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { E2E_ORIGIN, sessionFile } from '../support/e2e-session';

test.use({ storageState: sessionFile('admin@demo') });

const HEADER = 56;
const SIDEBAR = 248;
const RAIL = 64;

const box = (page: Page, selector: string) =>
  page.locator(selector).first().boundingBox();

const hydrated = (page: Page) =>
  page.waitForFunction(() =>
    Object.keys(document.querySelector('[data-app-header] button')!).some(
      (key) => key.startsWith('__reactProps$'),
    ),
  );

test('the sole vacancy vertical filter fits 320 px and can clear an unavailable vertical [D150]', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(
    '/vacancies?vertical=99999999-9999-4999-8999-999999999999&q=buyer&status=OPEN&urgency=URGENT&limit=50&cursor=10',
  );
  const filter = page.locator('[data-app-header]').getByRole('button', {
    name: messages.shell.verticalFilter.replace(
      '{name}',
      messages.vacancies.unknownVertical,
    ),
    exact: true,
  });
  await expect(filter).toBeVisible();
  expect((await filter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('#vacancies-filter-vertical')).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await filter.click();
  await page
    .getByRole('menuitemradio', {
      name: messages.shell.allVerticals,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/vertical=all/);
  expect(
    Object.fromEntries(new URLSearchParams(new URL(page.url()).search)),
  ).toEqual({
    q: 'buyer',
    status: 'OPEN',
    urgency: 'URGENT',
    limit: '50',
    vertical: 'all',
  });
});

async function open(page: Page, sidebar: 'expanded' | 'collapsed') {
  await page
    .context()
    .addCookies([{ name: 'sidebar', value: sidebar, url: E2E_ORIGIN }]);
  await page.goto('/profile', { waitUntil: 'domcontentloaded' });
}

test.describe('desktop shell geometry [M6]', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'the sidebar exists from 1024 px');
  });

  for (const [state, width] of [
    ['expanded', SIDEBAR],
    ['collapsed', RAIL],
  ] as const) {
    test(`${state}: header ${HEADER}, sidebar ${width}, content starts at the sidebar edge before and after hydration`, async ({
      page,
    }) => {
      await open(page, state);
      const beforeHydration = await box(page, '[data-app-header]');
      expect(beforeHydration).toMatchObject({ x: width, height: HEADER });
      expect((await box(page, 'aside'))!.width).toBe(width);
      await expect(
        page.getByRole('button', {
          name:
            state === 'expanded'
              ? messages.shell.collapseSidebar
              : messages.shell.expandSidebar,
        }),
      ).toBeVisible();
      await hydrated(page);
      expect(await box(page, '[data-app-header]')).toEqual(beforeHydration);
    });
  }

  test('the toggle moves the content edge between 248 and 64 and keeps the header height', async ({
    page,
  }) => {
    await open(page, 'expanded');
    await hydrated(page);
    await page
      .getByRole('button', { name: messages.shell.collapseSidebar })
      .click();
    await expect
      .poll(() => box(page, '[data-app-header]'))
      .toMatchObject({
        x: RAIL,
        height: HEADER,
      });
    await page
      .getByRole('button', { name: messages.shell.expandSidebar })
      .click();
    await expect
      .poll(() => box(page, '[data-app-header]'))
      .toMatchObject({
        x: SIDEBAR,
        height: HEADER,
      });
  });

  for (const state of ['expanded', 'collapsed'] as const) {
    test(`${state}: the active item has a 3 px marker that survives forced colours`, async ({
      page,
    }) => {
      await open(page, state);
      const active = page
        .getByRole('navigation', { name: messages.shell.mainNav })
        .locator('a[aria-current="page"]');
      const marker = () =>
        active.evaluate((link) => {
          const style = getComputedStyle(link, '::before');
          return {
            width: style.width,
            content: style.content,
            color: style.backgroundColor,
            adjust: style.forcedColorAdjust,
          };
        });
      const normal = await marker();
      expect(normal).toMatchObject({ width: '3px' });
      expect(normal.color).not.toBe('rgba(0, 0, 0, 0)');
      await page.emulateMedia({ forcedColors: 'active' });
      const forced = await marker();
      expect(forced).toMatchObject({ width: '3px', adjust: 'none' });
      expect(forced.color).not.toBe('rgba(0, 0, 0, 0)');
      const inactive = page
        .getByRole('navigation', { name: messages.shell.mainNav })
        .locator('a:not([aria-current])')
        .first();
      expect(
        await inactive.evaluate(
          (link) => getComputedStyle(link, '::before').content,
        ),
      ).toBe('none');
    });
  }
});

test('on a touch screen the header is 56 high and every header control is at least 44 px [D3]', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'touch layout');
  await page.goto('/profile');
  await expect(
    page.getByRole('button', { name: new RegExp(messages.theme.label) }),
  ).toBeVisible();
  expect((await box(page, '[data-app-header]'))!.height).toBe(HEADER);
  const controls = await page
    .locator('[data-app-header] :is(button, a)')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => node.getBoundingClientRect())
        .filter((rect) => rect.width > 0)
        .map((rect) => [rect.width, rect.height]),
    );
  expect(controls.length).toBeGreaterThanOrEqual(3);
  for (const [width, height] of controls) {
    expect(Math.min(width!, height!)).toBeGreaterThanOrEqual(44);
  }
});

test('on a touch tablet the vertical selector and the menu button are at least 44 px high [D3]', async ({
  browser,
  isMobile,
}) => {
  test.skip(!isMobile, 'touch layout');
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    storageState: sessionFile('admin@demo'),
    viewport: { width: 900, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto('/vacancies');
    const selector = page.getByRole('button', {
      name: new RegExp(`^${messages.shell.verticalFilter.split('{name}')[0]}`),
    });
    await expect(selector).toBeVisible();
    for (const control of [
      selector,
      page.getByRole('button', { name: messages.shell.openMenu }),
    ]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await box(page, '[data-app-header]'))!.height).toBe(HEADER);
  } finally {
    await context.close();
  }
});
