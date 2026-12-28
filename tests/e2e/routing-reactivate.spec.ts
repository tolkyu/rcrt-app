import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import type { CandidateCard } from '../../lib/schemas/candidate-card';
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  forEachTheme,
  freezeWallClockValues,
  viewportOf,
} from './screens';
import {
  advance,
  as,
  bumpVersion,
  candidateName,
  cleanup,
  copy,
  declineAsTeamLead,
  seedApplication,
  status,
  write,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const POSITION = 'Медіабаєр — Facebook';
const s = messages.applications.reactivate;
const submit = messages.applications.submitPosition;

const seeded: Seeded[] = [];

test.beforeEach(async () => {
  test.setTimeout(300_000);
  await resetRateLimits();
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.splice(0)) {
    const api = await as(HEAD);
    const card = (await (
      await api.get(`/api/v1/candidates/${item.candidateId}`)
    ).json()) as CandidateCard;
    await api.dispose();
    for (const application of card.applications)
      if (application.id !== item.applicationId)
        await cleanup({
          candidateId: item.candidateId,
          applicationId: application.id,
        });
    await cleanup(item);
  }
});

const freezeServerRender = (page: Page) =>
  page.route(
    (url) => url.pathname.startsWith('/candidates/'),
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: freezeWallClockValues(await response.text()),
      });
    },
  );

async function take(page: Page, info: TestInfo, file: string) {
  const theme = await page.evaluate(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  await expectNoWallClock(page);
  await captureScreen(
    page,
    info,
    `${file}-${viewportOf(info)}-${theme}.png`,
    'phase-3',
    { deviceViewport: true },
  );
}

async function openCard(page: Page, candidateId: string) {
  await freezeServerRender(page);
  await openHydrated(page, `/candidates/${candidateId}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectCvSettled(page);
}

async function seedClosed(info: TestInfo, label: string) {
  const item = await seedApplication(RECRUITER, candidateName(info, label));
  seeded.push(item);
  await bumpVersion(RECRUITER, item.applicationId);
  return item;
}

const entry = (page: Page) => page.locator('[data-card-action="reactivate"]');
const dialogOf = (page: Page) => page.getByRole('dialog', { name: s.title });
const confirmOf = (page: Page) =>
  dialogOf(page).getByRole('button', { name: s.title, exact: true });

async function chooseVacancy(page: Page) {
  const api = await as(RECRUITER);
  const list = (await (
    await api.get('/api/v1/vacancies?status=OPEN&limit=100')
  ).json()) as { items: { id: string; number: string }[] };
  await api.dispose();
  const { number } = list.items.find(
    (item) => item.id === demoVacancyId('recruiter-initiated-creative'),
  )!;
  const field = dialogOf(page).getByRole('combobox', { name: s.vacancy });
  await field.click();
  await field.fill(number);
  await page.getByRole('option', { name: new RegExp(`^${number} `) }).click();
}

async function choosePosition(page: Page) {
  await dialogOf(page).getByRole('radio', { name: s.position }).click();
  await dialogOf(page).getByRole('combobox', { name: submit.position }).click();
  await page.getByRole('option', { name: POSITION, exact: true }).click();
}

test.describe('owner', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('returns a closed candidate to a vacancy [ROUTE-11, D216, SHOT-01..03]', async ({
    page,
  }, info) => {
    const item = await seedClosed(info, 'повернути у вакансію');
    await freezeGalleryClock(page, { wallClock: true });

    await forEachTheme(page, async () => {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await openCard(page, item.candidateId);
      await expect(entry(page)).toBeVisible();
      await entry(page).evaluate((node) =>
        node.scrollIntoView({ block: 'center' }),
      );
      await expect(entry(page)).toBeInViewport();
      await take(page, info, '368-recruiter-candidate-reactivate-entry');
      await entry(page).click();
      const dialog = dialogOf(page);
      await expect(
        dialog.getByRole('radio', { name: s.vacancy }),
      ).toBeFocused();
      await expect(dialog.getByText(s.consequence)).toBeVisible();
      await chooseVacancy(page);
      await page.route(/\/reactivate$/, (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            code: 'TL_REJECTED_RECENTLY',
            errors: [],
            details: {
              pending: 'TL_REJECTED_RECENTLY',
              rejectedOn: '2026-10-02',
            },
          }),
        }),
      );
      await confirmOf(page).click();
      await expect(dialog.getByRole('alert')).toContainText('02.10.2026');
      await expect(confirmOf(page)).toBeFocused();
      await take(page, info, '369-recruiter-reactivate-warning');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(entry(page)).toBeFocused();
    });

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await openCard(page, item.candidateId);
    await entry(page).click();
    await chooseVacancy(page);
    await confirmOf(page).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(status(page)).toContainText(copy.status.new);
    await expect(page.locator('[data-pipeline-status]')).toBeFocused();
    await expect(entry(page)).toHaveCount(0);
  });

  test('keeps the dialog and the key after a lost response [ROUTE-11]', async ({
    page,
  }, info) => {
    const item = await seedClosed(info, 'повторити повернення');
    const keys: (string | undefined)[] = [];
    await openCard(page, item.candidateId);
    await entry(page).click();
    await chooseVacancy(page);
    await page.route(/\/reactivate$/, async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) {
        await route.fetch();
        await route.abort('failed');
      } else await route.continue();
    });
    await confirmOf(page).click();
    await expect(dialogOf(page).getByRole('alert')).toContainText(
      s.unconfirmed,
    );
    await confirmOf(page).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(status(page)).toContainText(copy.status.new);
    expect(keys[1]).toBe(keys[0]);
  });
});

test.describe('head recruiter', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('returns a closed candidate to a position [ROUTE-11, SHOT-01..03]', async ({
    page,
  }, info) => {
    const item = await seedClosed(info, 'повернути на посаду');
    await freezeGalleryClock(page, { wallClock: true });

    await forEachTheme(page, async () => {
      await openCard(page, item.candidateId);
      await entry(page).click();
      await choosePosition(page);
      await expect(dialogOf(page).getByText('тімлід:')).toBeVisible();
      await take(page, info, '370-head-recruiter-reactivate-position');
    });

    await openCard(page, item.candidateId);
    await entry(page).click();
    await choosePosition(page);
    await expect(dialogOf(page).getByText('тімлід:')).toBeVisible();
    await confirmOf(page).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(status(page)).toContainText(copy.status.new);
    await expect(page.locator('[data-pipeline-status]')).toBeFocused();
  });
});

const refusedFor = async (user: E2EUser, item: Seeded) => {
  const api = await as(user);
  const response = await write(
    api,
    `/applications/${item.applicationId}/reactivate`,
    { expectedVersion: 1, vacancyId: item.applicationId },
  );
  expect(response.status()).toBe(404);
  const card = await api.get(`/api/v1/candidates/${item.candidateId}`);
  await api.dispose();
  return card.status();
};

async function seedDeclined(info: TestInfo, label: string) {
  const item = await seedApplication(RECRUITER, candidateName(info, label));
  seeded.push(item);
  await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
  await declineAsTeamLead(item.applicationId);
  return item;
}

test.describe('team lead', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('sees the closed card without return to work [ROUTE-11]', async ({
    page,
  }, info) => {
    const item = await seedDeclined(info, 'без права тімлід');
    expect(await refusedFor('vasyl.tl@demo', item)).toBe(200);
    await openCard(page, item.candidateId);
    await expect(entry(page)).toHaveCount(0);
  });
});

test('refuses another recruiter [ROUTE-11]', async () => {
  const item = await seedDeclined(test.info(), 'без права рекрутер');
  expect(await refusedFor('recruiter2.gambling@demo', item)).toBe(404);
});
