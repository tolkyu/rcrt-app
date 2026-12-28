import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  collapsedActionTarget,
  openCollapsedAction,
} from './support/card-actions';
import { removeCandidates } from '../support/candidate-db';
import {
  address,
  createByApi,
  domain,
  expectTouchTarget,
  shotBothThemes,
} from './support/candidate';
import { installFixedClock } from './screens';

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

test.describe('recruiter1.gambling@demo adds to a vacancy from the card [STORY-CAND-03-1, CAND-03]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test.beforeEach(async () => {
    await removeCandidates(domain());
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await removeCandidates(domain());
  });

  test('picks a vacancy, stays on the card, refreshes it and returns focus on close', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page, [], { wallClock: true });
    const id = await createByApi({
      fullName: 'Дарина Поліщук',
      email: address('daryna'),
    });
    const applications: string[] = [];
    await page.route(/\/api\/v1\/applications$/, async (route) => {
      const body = route.request().postDataJSON() as {
        candidateId: string;
        vacancyId: string;
      };
      applications.push(body.candidateId);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-4000-8000-000000000501',
          candidateId: body.candidateId,
          vacancyId: body.vacancyId,
          verticalId: '00000000-0000-4000-8000-000000000502',
          positionId: null,
          stage: 'NEW',
          ownerId: '00000000-0000-4000-8000-000000000503',
          sourcerId: '00000000-0000-4000-8000-000000000503',
          sourceType: 'DIRECT',
          version: 1,
          stageEnteredAt: '2026-11-20T08:00:00.000Z',
          createdAt: '2026-11-20T08:00:00.000Z',
        }),
      });
    });
    await openHydrated(page, `/candidates/${id}`);
    const addTrigger = collapsedActionTarget(
      page,
      messages.candidates.actions.addToVacancy,
    );
    await expect(addTrigger).toBeVisible();
    await expectTouchTarget(testInfo, addTrigger);
    await checkAccessibility(page, testInfo);
    await shotBothThemes(
      page,
      testInfo,
      '112-recruiter-candidate-card-add-to-vacancy',
    );

    await openCollapsedAction(page, messages.candidates.actions.addToVacancy);
    const dialog = page.getByRole('dialog', {
      name: messages.applications.add.title,
    });
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole('button', { name: messages.common.close, exact: true })
      .last()
      .click();
    await expect(dialog).toBeHidden();
    await expect(addTrigger).toBeFocused();

    await openCollapsedAction(page, messages.candidates.actions.addToVacancy);
    const reread = page.waitForRequest(
      (request) =>
        request.method() === 'GET' &&
        request.url().endsWith(`/api/v1/candidates/${id}`),
    );
    await dialog
      .getByRole('button', { name: /^Додати кандидата до вакансії/ })
      .first()
      .click();
    await expect(dialog).toBeHidden();
    await reread;
    await expect(page).toHaveURL(new RegExp(`/candidates/${id}$`));
    expect(applications).toEqual([id]);
  });
});

test.describe('recruiter1.gambling@demo chooses the owner when none is determined [STORY-CAND-03-1, D142]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('lists the recruiters of the vertical and adds with the chosen one', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page, [], { wallClock: true });
    const sent: (string | undefined)[] = [];
    await page.route(/\/api\/v1\/applications$/, async (route) => {
      const body = route.request().postDataJSON() as {
        candidateId: string;
        vacancyId: string;
        ownerId?: string;
      };
      sent.push(body.ownerId);
      if (!body.ownerId)
        return route.fulfill({
          status: 400,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            code: 'VALIDATION_FAILED',
            errors: [{ path: 'body.ownerId', code: 'required' }],
          }),
        });
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-4000-8000-000000000501',
          candidateId: body.candidateId,
          vacancyId: body.vacancyId,
          verticalId: '00000000-0000-4000-8000-000000000502',
          positionId: null,
          stage: 'NEW',
          ownerId: body.ownerId,
          sourcerId: '00000000-0000-4000-8000-000000000503',
          sourceType: 'DIRECT',
          version: 1,
          stageEnteredAt: '2026-11-20T08:00:00.000Z',
          createdAt: '2026-11-20T08:00:00.000Z',
        }),
      });
    });
    await openHydrated(page, `/candidates/${IHOR.id}`);
    await openCollapsedAction(page, messages.candidates.actions.addToVacancy);
    const dialog = page.getByRole('dialog', {
      name: messages.applications.add.title,
    });
    await dialog
      .getByRole('button', { name: /^Додати кандидата до вакансії/ })
      .first()
      .click();
    await expect(
      dialog.getByRole('heading', { name: messages.applications.owner.title }),
    ).toBeFocused();
    await expect(
      dialog.getByRole('radio', { name: 'Марія Шевченко' }),
    ).toBeChecked();
    const pick = dialog.getByRole('button', {
      name: messages.applications.owner.pick,
    });
    await expect(pick).toBeVisible();
    await expectTouchTarget(testInfo, pick);
    await checkAccessibility(page, testInfo);
    await shotBothThemes(
      page,
      testInfo,
      '114-recruiter-candidate-card-add-to-vacancy-owner',
    );
    await pick.click();
    await expect(dialog).toBeHidden();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test.describe('hr@demo sees no add action on a card [STORY-CAND-03-1]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('shows the card without «Додати до вакансії»', async ({ page }) => {
    await openHydrated(page, `/candidates/${IHOR.id}`);
    await expect(
      page.getByRole('heading', { level: 1, name: IHOR.name }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: messages.candidates.actions.addToVacancy,
      }),
    ).toHaveCount(0);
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

test.describe('admin@demo reads the date and author on the stage bar [HIST-02, D281]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('opens the author by hover and keyboard on desktop and by tap on a phone', async ({
    page,
    isMobile,
  }, testInfo) => {
    await openHydrated(page, `/candidates/${IHOR.id}`);
    const view = page
      .getByRole('group', { name: card.stepper })
      .locator(`[data-view="${isMobile ? 'compact' : 'full'}"]`);
    const date = view.locator('[data-stage="PROBATION"] button');
    const bubble = page.locator('[data-stage-author]');
    await expect(date).toHaveText(/^\d{2}\.\d{2}\.\d{4}, \S/);
    await expectTouchTarget(testInfo, date);
    const before = await date.boundingBox();

    if (isMobile) {
      await date.tap();
      await expect(bubble).toHaveText(/\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
      await checkAccessibility(page, testInfo);
      await page.getByRole('heading', { level: 1 }).tap();
      await expect(bubble).toBeHidden();
      await page.setViewportSize({ width: 320, height: 720 });
      await date.tap();
      await expect(bubble).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(320);
      return;
    }

    await date.hover();
    await expect(bubble).toHaveText(/\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/);
    expect(await date.boundingBox()).toEqual(before);
    await bubble.hover();
    await expect(bubble).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(bubble).toBeHidden();

    await view.locator('[data-stage="OFFER"] button').focus();
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await expect(bubble).toBeVisible();
    await checkAccessibility(page, testInfo);
    await page.keyboard.press('Escape');
    await expect(bubble).toBeHidden();
    await expect(date).toBeFocused();
  });
});
