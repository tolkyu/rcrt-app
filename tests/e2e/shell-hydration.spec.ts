import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { waitForHydration } from '../support/hydration';

test.use({ storageState: sessionFile('admin@demo') });

const selector = (page: Page) =>
  page.getByRole('button', {
    name: new RegExp(`^${messages.shell.verticalFilter.split('{name}')[0]}`),
  });

// The call form is in the selector code only; the message bundle carries `"verticalFilter":` and the menu chunk `verticalFilterTitle`.
const SELECTOR_CHUNK = '("verticalFilter",';

test('a transient header chunk failure exposes retry and retry restores the real vacancy filter [D150]', async ({
  page,
}) => {
  let failing = true;
  const blocked: string[] = [];
  await page.route('**/_next/static/chunks/**', async (route) => {
    try {
      const response = await route.fetch();
      const body = await response.text();
      if (failing && body.includes(SELECTOR_CHUNK)) {
        blocked.push(route.request().url());
        await route.abort('failed');
        return;
      }
      await route.fulfill({ response, body });
    } catch (error) {
      if (!page.isClosed() && !page.context().isClosed()) throw error;
    }
  });
  try {
    await page.goto('/vacancies?status=OPEN&limit=50', {
      waitUntil: 'domcontentloaded',
    });
    await waitForHydration(page);
    const retry = page.getByRole('button', {
      name: messages.shell.verticalFilterRetry,
      exact: true,
    });
    await expect(retry).toBeVisible();
    expect(blocked.length).toBeGreaterThan(0);
    await expect(selector(page)).toHaveCount(0);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.vacancies.title,
        exact: true,
      }),
    ).toBeVisible();
    failing = false;
    await retry.click();
    await expect(selector(page)).toBeVisible();
    await expect(retry).toHaveCount(0);
    await selector(page).click();
    await page
      .getByRole('menuitemradio', { name: 'Крипто', exact: true })
      .click();
    await expect(selector(page)).toHaveText('Крипто');
    await expect
      .poll(() => new URL(page.url()).searchParams.get('vertical'))
      .toMatch(/^[0-9a-f-]{36}$/);
    expect(new URL(page.url()).searchParams.get('status')).toBe('OPEN');
    expect(new URL(page.url()).searchParams.get('limit')).toBe('50');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('the header vertical selector is a button only once its code can answer a press [hydration, held chunk]', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held: string[] = [];
  await page.route('**/_next/static/chunks/**', async (route) => {
    try {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes(SELECTOR_CHUNK)) {
        held.push(route.request().url());
        await gate;
      }
      await route.fulfill({ response, body });
    } catch (error) {
      if (!page.isClosed() && !page.context().isClosed()) throw error;
    }
  });
  try {
    await page.goto('/vacancies', { waitUntil: 'domcontentloaded' });
    await expect
      .poll(() => held.length, { message: 'selector chunk requested' })
      .toBeGreaterThan(0);
    await expect(
      page.getByRole('button', { name: messages.shell.userMenu }),
    ).toBeVisible();
    await page.waitForFunction(() => {
      const button = document.querySelector('header button');
      return (
        button !== null &&
        Object.keys(button).some((key) => key.startsWith('__reactProps$'))
      );
    });
    await expect(selector(page)).toHaveCount(0);
    release();
    const button = selector(page);
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.getByRole('menu')).toBeVisible();
  } finally {
    release();
  }
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('shell controls are disabled, undimmed and in place until scripts hydrate, then answer the first press [PERF-04]', async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/_next/static/chunks/**', async (route) => {
      if (route.request().resourceType() === 'script') await gate;
      await route.continue().catch(() => undefined);
    });
    try {
      await page.goto('/profile', { waitUntil: 'commit' });
      const more = page.getByRole('button', {
        name: messages.shell.more,
        exact: true,
      });
      const userMenu = page.getByRole('button', {
        name: messages.shell.userMenu,
      });
      await expect(more).toBeVisible();
      await expect(more).toBeDisabled();
      await expect(userMenu).toBeDisabled();
      await expect(userMenu).toHaveCSS('opacity', '1');
      const before = await more.boundingBox();
      release();
      await expect(more).toBeEnabled();
      expect(await more.boundingBox()).toEqual(before);
      await more.click();
      const sheet = page.getByRole('dialog', {
        name: messages.shell.moreTitle,
      });
      await expect(sheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(more).toBeFocused();
    } finally {
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
});
