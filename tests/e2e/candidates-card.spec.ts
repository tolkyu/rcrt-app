import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';

const IHOR = {
  id: demoCandidateId('ihor-bondarenko'),
  name: 'Ігор Бондаренко',
};
const FOREIGN = {
  id: demoCandidateId('taras-new'),
  name: 'Павло Литвиненко',
};
const card = messages.candidates.card;

test.describe('recruiter1.gambling@demo opens an own candidate by URL [CAND-04-2, CARD-10]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('shows the card with contacts, history and no denial', async ({
    page,
  }, testInfo) => {
    const response = await openHydrated(page, `/candidates/${IHOR.id}`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: IHOR.name }),
    ).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(IHOR.name));
    await expect(
      page.getByRole('heading', { name: card.contacts, exact: true }),
    ).toBeVisible();
    await expect(page.getByText(card.unavailable)).toHaveCount(0);
    await checkAccessibility(page, testInfo);

    if (testInfo.project.name.endsWith('mobile'))
      await page
        .getByRole('radio', { name: card.tabs.history, exact: true })
        .click();
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: messages.candidates.history.title,
      }),
    ).toBeVisible();
  });
});

test.describe('vasyl.tl@demo opens candidates outside the own vacancies [CAND-04-2, CARD-10, VIS-02]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('answers a real 404 with no name, in the title or anywhere, for an invisible, an unknown and a malformed id', async ({
    page,
  }) => {
    for (const id of [FOREIGN.id, randomUUID(), 'not-a-uuid']) {
      const response = await page.goto(`/candidates/${id}`);
      expect(response?.status(), id).toBe(404);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: messages.errors.notFoundTitle,
        }),
      ).toBeVisible();
      expect(await page.title(), id).not.toContain(FOREIGN.name);
      expect(await page.content(), id).not.toContain(FOREIGN.name);
    }
  });

  test('opens a candidate on an own application without contacts', async ({
    page,
  }) => {
    const response = await openHydrated(page, `/candidates/${IHOR.id}`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: IHOR.name }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: card.contacts, exact: true }),
    ).toHaveCount(0);
  });
});
