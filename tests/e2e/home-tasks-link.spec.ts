import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { viewportOf } from './screens';
import {
  advance,
  as,
  button,
  candidateName,
  cleanup,
  copy,
  dialogOf,
  seedApplication,
  toast,
  write,
  type Seeded,
} from './support/pipeline';

const HEAD = 'head.recruiter.gambling@demo';
const FIRST = demoVacancyId('vasyl-facebook-senior');
const SECOND = demoVacancyId('taras-facebook');
const NAME = 'Орест Тасківський';

const mutation = () => ({
  ...MUTATION_HEADERS,
  'idempotency-key': randomUUID(),
});

test.use({ storageState: sessionFile(HEAD) });

test('a task link with ?app= opens a candidate with two applications on the right one [UI-01, D196]', async ({
  page,
}) => {
  const verticals = (await (
    await page.request.get('/api/v1/verticals')
  ).json()) as { items: { id: string; name: string }[] };
  const created = await page.request.post('/api/v1/candidates', {
    headers: mutation(),
    data: {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName: NAME,
      sourceChannel: 'DJINNI',
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const candidateId = ((await created.json()) as { id: string }).id;
  const add = async (vacancyId: string) => {
    const response = await page.request.post('/api/v1/applications', {
      headers: mutation(),
      data: { candidateId, vacancyId },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  try {
    const first = await add(FIRST);
    const withdrawn = await page.request.post(
      `/api/v1/applications/${first}/withdraw`,
      { headers: mutation(), data: { expectedVersion: 1 } },
    );
    expect(withdrawn.status(), await withdrawn.text()).toBe(200);
    const second = await add(SECOND);
    const selector = page.getByLabel(messages.candidates.card.application);
    await openHydrated(page, `/candidates/${candidateId}?app=${first}`);
    await expect(selector).toHaveValue(first);
    await openHydrated(page, `/candidates/${candidateId}?app=${second}`);
    await expect(selector).toHaveValue(second);
  } finally {
    const card = (await (
      await page.request.get(`/api/v1/candidates/${candidateId}`)
    ).json()) as { version: number; applications: { id: string }[] };
    for (const { id } of card.applications)
      await page.request.post(`/api/v1/applications/${id}/withdraw`, {
        headers: mutation(),
        data: { expectedVersion: 1 },
      });
    const fresh = (await (
      await page.request.get(`/api/v1/candidates/${candidateId}`)
    ).json()) as { version: number };
    await page.request.post(`/api/v1/candidates/${candidateId}/delete`, {
      headers: mutation(),
      data: {
        expectedVersion: fresh.version,
        reason: 'Прибирання після тесту',
      },
    });
  }
});

test.describe('a Team Lead on a phone', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });
  let seeded: Seeded | null = null;
  test.afterEach(() => cleanup(seeded));

  test('decides from the task row with the card dialogs [UI-01, PIPE-09]', async ({
    page,
  }, testInfo) => {
    test.skip(viewportOf(testInfo) !== 'mobile', 'mobile-only buttons');
    const name = candidateName(testInfo, 'decide');
    seeded = await seedApplication(HEAD, name);
    await advance(HEAD, seeded.applicationId, 'SUBMITTED_TO_TL');
    await openHydrated(page, '/home');
    const tasks = messages.dashboard.tasks;
    const label = (template: string) => template.replace('{name}', name);
    const accept = button(page, label(tasks.decide.acceptLabel));
    const decline = button(page, label(tasks.decide.declineLabel));
    const more = button(page, tasks.showMore);
    while (!(await accept.isVisible())) await more.click();

    await decline.click();
    await expect(dialogOf(page)).toContainText(copy.decline.title);
    await expect(dialogOf(page)).toContainText(name);
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(decline).toBeFocused();

    await accept.click();
    await button(page, copy.accept.confirm).last().click();
    await expect(toast(page, copy.accept.done)).toBeVisible();
    await expect(accept).toHaveCount(0);
  });
});

test.describe('a mention in a comment', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });
  let seeded: Seeded | null = null;
  test.beforeEach(() => resetRateLimits());
  test.afterEach(async () => {
    await resetRateLimits();
    await cleanup(seeded);
    seeded = null;
  });

  test('opens the card on the comments of that application and back returns home [CAND-04, UI-01, D233]', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const name = candidateName(testInfo, 'mention');
    seeded = await seedApplication(HEAD, name);
    const { applicationId } = seeded;
    await advance(HEAD, applicationId, 'SUBMITTED_TO_TL');
    const api = await as(HEAD);
    const readers = (await (
      await api.get(`/api/v1/applications/${applicationId}/mentionable`)
    ).json()) as { items: { userId: string; role: string }[] };
    const lead = readers.items.find((item) => item.role === 'TEAM_LEAD')!;
    const newest = 'Подивіться, будь ласка, портфоліо кандидата.';
    for (const body of [
      ...Array.from({ length: 8 }, (_, n) => `Робоча нотатка номер ${n + 1}.`),
      newest,
    ]) {
      const response = await write(
        api,
        `/applications/${applicationId}/comments`,
        { body, ...(body === newest ? { mentionIds: [lead.userId] } : {}) },
      );
      expect(response.status(), await response.text()).toBe(201);
    }
    await api.dispose();

    await openHydrated(page, '/home');
    const tasks = messages.dashboard.tasks;
    const row = page
      .getByRole('link')
      .filter({ hasText: tasks.kind.MENTION })
      .filter({ hasText: name });
    const more = button(page, tasks.showMore);
    while (!(await row.isVisible())) await more.click();
    await expect(row).not.toContainText(newest);
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await row.click();

    await expect(page).toHaveURL(
      new RegExp(`\\?app=${applicationId}&tab=comments$`),
    );
    const block = page.getByRole('region', {
      name: messages.candidates.comments.title,
      exact: true,
    });
    await expect(block.getByRole('heading', { level: 2 })).toBeFocused();
    await expect(block.getByRole('listitem').last()).toContainText(newest);
    await expect(block.getByRole('listitem').last()).toBeInViewport();
    if (viewportOf(testInfo) === 'mobile')
      await expect(
        page
          .getByRole('radiogroup', { name: messages.candidates.card.title })
          .getByRole('radio', { name: messages.candidates.card.tabs.comments }),
      ).toBeChecked();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await checkAccessibility(page, testInfo);

    await page.goBack();
    await expect(page).toHaveURL(/\/home$/);
    await expect(row).toBeVisible();
  });
});
