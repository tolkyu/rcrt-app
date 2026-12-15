import { expect, test, type Page } from '@playwright/test';
import type { VacancyPoolPage } from '../../lib/schemas/vacancy-pool';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { E2E_ORIGIN } from '../support/origins';
import { demoVacancy } from '../support/vacancy-demo';

const p = messages.vacancies.pool;
const action = messages.vacancies.actions.proposeFromPool;
const v1 = demoVacancy(1);
const onHold = demoVacancy(2);

const open = async (page: Page, vacancy = v1) => {
  await openHydrated(page, `/vacancies/${vacancy.id}`);
  await expect(
    page.getByRole('heading', {
      level: 2,
      name: messages.vacancies.candidates.title,
    }),
  ).toBeVisible();
};
const post = (page: Page, vacancyId: string, data: unknown = {}) =>
  page.request.post(`/api/v1/vacancies/${vacancyId}/pool-candidates`, {
    data,
    headers: { 'x-csrf-protection': '1', origin: E2E_ORIGIN },
  });

test.describe('head.recruiter.gambling@demo', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('opens the picker, lists the pool and narrows it with a search sent in the body [STORY-CAND-03-3]', async ({
    page,
  }, testInfo) => {
    await open(page);
    const bodies: unknown[] = [];
    await page.route(/\/pool-candidates$/, (route) => {
      bodies.push(route.request().postDataJSON());
      return route.fallback();
    });
    await page.getByRole('button', { name: action }).click();
    const dialog = page.getByRole('dialog', { name: p.title });
    const rows = dialog
      .getByRole('list', { name: p.listLabel })
      .getByRole('listitem');
    await expect(rows.first()).toBeVisible();
    await checkAccessibility(page, testInfo);
    const first = (await rows.first().locator('span').first().textContent())!;
    await dialog
      .getByRole('searchbox', { name: p.searchLabel })
      .fill(first.slice(0, 4));
    await expect.poll(() => bodies.at(-1)).toEqual({ q: first.slice(0, 4) });
    await expect(rows.filter({ hasText: first })).toHaveCount(1);
    await dialog.getByRole('searchbox', { name: p.searchLabel }).fill('яяяяяя');
    await expect(dialog.getByText(p.emptySearch)).toBeVisible();
    expect(page.url()).not.toContain('яяя');
  });

  test('answers 20 per page at most and never lists a candidate with an active application [D160]', async ({
    page,
  }) => {
    await open(page);
    const response = await post(page, v1.id);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as VacancyPoolPage;
    expect(body.items.length).toBeLessThanOrEqual(20);
    const active = await page.request.get(
      `/api/v1/vacancies/${v1.id}/applications?state=active`,
    );
    const activeIds = new Set(
      (
        (await active.json()) as {
          items: { candidate: { id: string | null } }[];
        }
      ).items.map((item) => item.candidate.id),
    );
    for (const item of body.items) expect(activeIds.has(item.id)).toBe(false);
  });

  test('renders no action and refuses the API on a vacancy that is not open', async ({
    page,
  }) => {
    await open(page, onHold);
    await expect(page.getByRole('button', { name: action })).toHaveCount(0);
    const response = await post(page, onHold.id);
    expect(response.status()).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe(
      'VACANCY_NOT_OPEN',
    );
  });
});

const DENIED: readonly { user: E2EUser; status: number }[] = [
  { user: 'vasyl.tl@demo', status: 403 },
  { user: 'hr@demo', status: 403 },
  { user: 'finance@demo', status: 404 },
];

for (const { user, status } of DENIED)
  test.describe(`${user}`, () => {
    test.use({ storageState: sessionFile(user) });

    test(`gets no action and ${status} from the API [STORY-CAND-03-3]`, async ({
      page,
    }) => {
      if (user !== 'finance@demo') {
        await open(page);
        await expect(page.getByRole('button', { name: action })).toHaveCount(0);
      }
      const response = await post(page, v1.id);
      expect(response.status()).toBe(status);
    });
  });
