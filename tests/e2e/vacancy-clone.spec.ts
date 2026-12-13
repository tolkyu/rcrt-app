import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { problemFulfill } from '../support/problem';
import { demoVacancy } from '../support/vacancy-demo';
import { removeSeededDraft } from '../support/vacancy-draft-db';
import { IDEMPOTENCY_KEY } from './support/vacancy-create';
import { toastWith } from './support/vacancy-edit';

const t = messages.vacancies;
const c = t.clone;
const source = demoVacancy(5);
const sourcePath = `/vacancies/${source.id}`;
const CLONE_URL = /\/api\/v1\/vacancies\/[^/]+\/clone$/;
const COPY_PATH = /^\/vacancies\/[0-9a-f-]{36}$/;

const copyOpened = (page: Page) =>
  expect(page).toHaveURL(
    (url) => COPY_PATH.test(url.pathname) && url.pathname !== sourcePath,
  );

const cloneButton = (page: Page) =>
  page.getByRole('button', { name: c.action, exact: true });
const cardTitle = (page: Page) =>
  page.getByRole('heading', { level: 1, name: source.title });

async function forgetCopy(page: Page) {
  const id = new URL(page.url()).pathname.split('/').at(-1)!;
  if (id !== source.id) await removeSeededDraft(id, source.title);
}

test.describe('clone from the vacancy card [STORY-VAC-05-1, VAC-05, D154, D92]', () => {
  test.use({ storageState: sessionFile('recruiter2.gambling@demo') });
  test.describe.configure({ mode: 'serial' });

  test('one press makes the author’s private draft, opens it and says so; the action is a touch target and passes axe', async ({
    page,
    isMobile,
  }, testInfo) => {
    await openHydrated(page, sourcePath);
    await expect(cardTitle(page)).toBeVisible();
    const button = cloneButton(page);
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (isMobile)
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
    await checkAccessibility(page, testInfo);
    try {
      const request = page.waitForRequest(
        (r) => CLONE_URL.test(r.url()) && r.method() === 'POST',
      );
      await button.click();
      expect((await request).headers()['idempotency-key']).toMatch(
        IDEMPOTENCY_KEY,
      );
      await copyOpened(page);
      await expect(toastWith(page, c.done)).toBeVisible();
      await expect(cardTitle(page)).toBeVisible();
      await expect(page.getByText(t.draft.privateNote)).toBeVisible();
    } finally {
      await forgetCopy(page);
    }
  });

  test('a double press sends one request and makes one draft', async ({
    page,
  }) => {
    await openHydrated(page, sourcePath);
    let sent = 0;
    await page.route(CLONE_URL, async (route) => {
      sent += 1;
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    try {
      await cloneButton(page).dblclick();
      await copyOpened(page);
      expect(sent).toBe(1);
    } finally {
      await page.unroute(CLONE_URL);
      await forgetCopy(page);
    }
  });

  test('a refusal keeps the card, names the reason and lets the author press again', async ({
    page,
  }) => {
    await openHydrated(page, sourcePath);
    const refusals = [
      [409, 'DRAFT_LIMIT_REACHED', c.draftLimit.replace('{count}', '50')],
      [429, 'RATE_LIMITED', c.rateLimited],
      [404, 'NOT_FOUND', c.gone],
    ] as const;
    for (const [status, code, text] of refusals) {
      await page.route(CLONE_URL, async (route) =>
        route.fulfill(await problemFulfill(status, code)),
      );
      await cloneButton(page).click();
      await expect(toastWith(page, text)).toBeVisible();
      await expect(page).toHaveURL(sourcePath);
      await expect(cloneButton(page)).not.toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.unroute(CLONE_URL);
    }
  });

  test('a failed request offers «Повторити» and the retry carries the same Idempotency-Key', async ({
    page,
  }) => {
    await openHydrated(page, sourcePath);
    const keys: (string | undefined)[] = [];
    await page.route(CLONE_URL, async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) await route.abort('failed');
      else await route.continue();
    });
    try {
      await cloneButton(page).click();
      const failure = toastWith(page, c.failed);
      await expect(failure).toBeVisible();
      await failure.getByRole('button', { name: c.retry }).click();
      await copyOpened(page);
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
    } finally {
      await page.unroute(CLONE_URL);
      await forgetCopy(page);
    }
  });
});

for (const [user, number] of [
  ['vasyl.tl@demo', 1],
  ['hr@demo', 1],
  ['head.hr@demo', 1],
] as const) {
  test.describe(`${user} has no clone action [STORY-VAC-05-1, D154]`, () => {
    test.use({ storageState: sessionFile(user) });

    test('the card shows no «Клонувати»', async ({ page }) => {
      const own = demoVacancy(number);
      await openHydrated(page, `/vacancies/${own.id}`);
      await expect(
        page.getByRole('heading', { level: 1, name: own.title }),
      ).toBeVisible();
      await expect(cloneButton(page)).toHaveCount(0);
    });
  });
}
