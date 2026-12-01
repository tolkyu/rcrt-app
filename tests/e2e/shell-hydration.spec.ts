import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';

test.use({ storageState: sessionFile('admin@demo') });

const selector = (page: Page) =>
  page.getByRole('button', {
    name: new RegExp(`^${messages.shell.verticalFilter.split('{name}')[0]}`),
  });

// The call form is in the selector code only; the message bundle carries `"verticalFilter":` and the menu chunk `verticalFilterTitle`.
const SELECTOR_CHUNK = '("verticalFilter",';

test('the header vertical selector is a button only once its code can answer a press [hydration, held chunk]', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'the selector is hidden below 768 px');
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
      page.getByRole('button', { name: messages.shell.collapseSidebar }),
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
