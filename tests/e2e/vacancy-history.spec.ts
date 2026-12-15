import { expect, test, type Page } from '@playwright/test';
import type { VacancyApplicationPage } from '../../lib/schemas/vacancy-application';
import type { VacancyHistoryPage } from '../../lib/schemas/vacancy-history-page';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { demoVacancy } from '../support/vacancy-demo';

const h = messages.vacancies.history;
const v1 = demoVacancy(1);
const silent = demoVacancy(2);
const CARD_LINK = /^\/candidates\/[0-9a-f-]{36}\?app=[0-9a-f-]{36}$/;
const HISTORY_PATH = /\/api\/v1\/vacancies\/[^/]+\/history/;

const section = (page: Page) => page.getByRole('region', { name: h.title });
const events = (page: Page) => section(page).locator('[data-event-id]');
const more = (page: Page) =>
  section(page).getByRole('button', { name: h.loadMore });

async function open(page: Page, vacancy = v1) {
  await openHydrated(page, `/vacancies/${vacancy.id}`);
  await expect(
    page.getByRole('heading', { level: 2, name: h.title }),
  ).toBeVisible();
}

async function readAll(page: Page) {
  const items: VacancyHistoryPage['items'] = [];
  let cursor: string | null = null;
  do {
    const response = await page.request.get(
      `/api/v1/vacancies/${v1.id}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    expect(response.status()).toBe(200);
    const body = (await response.json()) as VacancyHistoryPage;
    items.push(...body.items);
    cursor = body.nextCursor;
  } while (cursor);
  return items;
}

async function openableApplications(page: Page) {
  const ids: string[] = [];
  for (const state of ['active', 'closed']) {
    const response = await page.request.get(
      `/api/v1/vacancies/${v1.id}/applications?state=${state}`,
    );
    expect(response.status()).toBe(200);
    const body = (await response.json()) as VacancyApplicationPage;
    ids.push(...body.items.map((item) => item.id));
  }
  return ids.sort();
}

const READERS: readonly E2EUser[] = [
  'head.recruiter.gambling@demo',
  'recruiter1.gambling@demo',
  'recruiter2.gambling@demo',
  'vasyl.tl@demo',
  'hr@demo',
];

for (const user of READERS)
  test.describe(`application events in the vacancy history: ${user} [STORY-VAC-04-5, VIS-02]`, () => {
    test.use({ storageState: sessionFile(user) });

    test('holds events of exactly the applications the viewer may open', async ({
      page,
    }) => {
      const items = await readAll(page);
      const added = items.flatMap((event) =>
        event.type === 'application.created'
          ? [event.candidate?.applicationId ?? null]
          : [],
      );
      const openable = await openableApplications(page);
      expect(added).toHaveLength(openable.length);
      for (const id of added) if (id) expect(openable).toContain(id);
      for (const event of items)
        if ('candidate' in event && event.candidate)
          expect(openable).toContain(event.candidate.applicationId);
    });
  });

test.describe('vacancy history on the card [STORY-VAC-04-5]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('shows a page of events and appends the rest', async ({
    page,
  }, testInfo) => {
    await open(page);
    await expect(events(page)).toHaveCount(30);
    await checkAccessibility(page, testInfo);
    await more(page).click();
    await expect.poll(() => events(page).count()).toBeGreaterThan(30);
  });

  test('opens the candidate card on that application', async ({ page }) => {
    await open(page);
    const link = section(page)
      .getByRole('link', { name: /^Картка кандидата:/ })
      .first();
    const href = (await link.getAttribute('href'))!;
    expect(href).toMatch(CARD_LINK);
    await link.click();
    await expect
      .poll(() => {
        const { pathname, search } = new URL(page.url());
        return pathname + search;
      })
      .toBe(href);
  });

  test('keeps the read events when the next page fails and reads it again', async ({
    page,
  }) => {
    let broken = true;
    await page.route(HISTORY_PATH, (route) => {
      if (broken && route.request().url().includes('cursor='))
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL' }),
        });
      return route.fallback();
    });
    await open(page);
    await more(page).click();
    await expect(section(page).getByText(h.pageError)).toBeVisible({
      timeout: 20_000,
    });
    await expect(events(page)).toHaveCount(30);
    broken = false;
    await section(page).getByRole('button', { name: h.retry }).click();
    await expect.poll(() => events(page).count()).toBeGreaterThan(30);
  });

  test('says so when there are no events yet', async ({ page }) => {
    await open(page, silent);
    await expect(section(page).getByText(h.empty)).toBeVisible();
    await expect(events(page)).toHaveCount(0);
  });

  test('fits a narrow screen with a full-size candidate link', async ({
    page,
    isMobile,
  }) => {
    await open(page);
    await expect(events(page).first()).toBeVisible();
    if (isMobile) await page.setViewportSize({ width: 320, height: 844 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    const box = (await section(page)
      .getByRole('link', { name: /^Картка кандидата:/ })
      .first()
      .boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  });
});

test.describe('vacancy history: no access [STORY-VAC-04-5, VIS-02]', () => {
  for (const user of ['finance@demo', 'recruiter.crypto@demo'] as const)
    test.describe(user, () => {
      test.use({ storageState: sessionFile(user) });

      test('gets a 404 with no events', async ({ page }) => {
        const response = await page.request.get(
          `/api/v1/vacancies/${v1.id}/history`,
        );
        expect(response.status()).toBe(404);
        expect(await response.text()).not.toMatch(/items|occurredAt/);
      });
    });
});
