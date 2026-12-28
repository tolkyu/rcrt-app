import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { offerViewSchema } from '../../lib/schemas/offer-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  ensureTemplate,
  formAndSendOffer,
  removeOfferData,
  sendOffer,
  stepOffer,
} from './support/offer';
import {
  addPolygraphAttempt,
  advance,
  as,
  candidateName,
  cleanup,
  openCard,
  placeLate,
  seedApplication,
  write,
  type Seeded,
} from './support/pipeline';

const OWNER = 'recruiter1.gambling@demo';
const t = messages.applications.offer;
const submit = messages.candidates.edit.submit;
const panel = (page: Page) =>
  page.getByRole('region', {
    name: messages.candidates.stages.OFFER,
    exact: true,
  });
const action = (page: Page, name: string) =>
  panel(page)
    .or(
      page.getByRole('group', {
        name: messages.candidates.stages.OFFER,
        exact: true,
      }),
    )
    .getByRole('button', { name, exact: true })
    .filter({ visible: true });
const dialogNamed = (page: Page, name: string) =>
  page.getByRole('dialog', { name, exact: true });
let seeded: Seeded | null = null;

test.beforeEach(() => {
  test.setTimeout(180_000);
});

let template: string | null = null;

test.afterEach(async () => {
  await cleanup(seeded);
  await removeOfferData(seeded?.applicationId, template);
  seeded = null;
  template = null;
});

async function seedAtOffer(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  seeded = await seedApplication(OWNER, name);
  await advance(OWNER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(seeded.applicationId, 'OFFER');
  await addPolygraphAttempt(seeded.applicationId);
  return name;
}

const close = messages.candidates.close;
const rejectButton = (page: Page) =>
  page.locator('[data-close-action="reject"]').filter({ visible: true });
const cancelledMessage = (page: Page) =>
  page
    .getByRole('region', {
      name: messages.applications.pipeline.cancellation.title,
    })
    .getByText(/^Добрий день! Пропозицію про роботу від .+ скасовано\.$/);

async function readOffer(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/offer`,
  );
  expect(response.status()).toBe(200);
  return offerViewSchema.parse(await response.json());
}

test.describe('HR offer draft [OFFER-01, OFFER-04]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('creates, edits and survives a concurrent change', async ({
    page,
  }, info) => {
    const name = await seedAtOffer(info, 'чернетка оферу');
    await openCard(page, seeded!, name);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.NONE);
    await action(page, t.actions.CREATE).click();
    const create = dialogNamed(page, t.actions.CREATE);
    const amount = create.getByRole('textbox', { name: t.fields.amount });
    await expect(amount).toBeFocused();
    await create.getByRole('button', { name: submit }).click();
    await expect(create).toContainText(t.errors.amountRequired);
    await expect(create).toContainText(t.errors.startDateRequired);
    await amount.fill('9 000');
    await expect(create).toContainText(t.warnings.SALARY_OUTSIDE_RANGE);
    await create.getByLabel(t.fields.startDate).fill('2099-03-01');
    await expect(
      create.getByRole('textbox', { name: t.fields.probationDays }),
    ).not.toBeEditable();
    await checkAccessibility(page, info);
    if (info.project.name.includes('mobile')) {
      await create
        .getByRole('textbox', { name: t.fields.additionalTerms })
        .focus();
      expect(
        await create.evaluate(
          (element) => element.scrollHeight - element.clientHeight,
        ),
      ).toBeLessThanOrEqual(1);
      await expect(
        create.getByRole('heading', { name: t.actions.CREATE }),
      ).toBeInViewport({ ratio: 1 });
      await expect(create.getByRole('button', { name: submit })).toBeInViewport(
        { ratio: 1 },
      );
    }
    await create.getByRole('button', { name: submit }).click();
    await expect(create).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.DRAFT);
    await expect(panel(page).getByRole('status')).toBeFocused();
    await expect(panel(page)).toContainText(t.warnings.SALARY_OUTSIDE_RANGE);
    await checkAccessibility(page, info);

    await action(page, t.actions.EDIT).click();
    const edit = dialogNamed(page, t.actions.EDIT);
    const terms = edit.getByRole('textbox', { name: t.fields.additionalTerms });
    await edit.getByRole('textbox', { name: t.fields.amount }).fill('3 000');
    await terms.fill('Текст користувача');
    const stored = await readOffer(page);
    const api = await as('head.hr@demo');
    const other = await api.patch(
      `/api/v1/applications/${seeded!.applicationId}/offer/draft`,
      {
        headers: {
          origin: new URL(page.url()).origin,
          'x-csrf-protection': '1',
          'idempotency-key': crypto.randomUUID(),
        },
        data: {
          expectedVersion: stored.applicationVersion,
          offerId: stored.versions[0]!.id,
          terms: {
            ...stored.versions[0]!.terms,
            additionalTerms: 'Зміна колеги',
          },
        },
      },
    );
    expect(other.status(), await other.text()).toBe(200);
    await api.dispose();
    await page.route('**/api/v1/applications/*/offer', async (route) => {
      await new Promise((done) => setTimeout(done, 2000));
      await route.continue();
    });
    await edit.getByRole('button', { name: submit }).click();
    await expect(edit).toContainText(
      messages.applications.pipeline.error.stale,
    );
    await expect(terms).toHaveValue('Текст користувача');
    await edit.getByRole('button', { name: submit }).click();
    await expect(edit).toHaveCount(0);
    await page.unrouteAll({ behavior: 'wait' });
    await expect(panel(page)).toContainText('Текст користувача');
    await checkAccessibility(page, info);
    const after = await readOffer(page);
    expect(after.versions[0]!.terms).toMatchObject({
      amountMinor: '300000',
      additionalTerms: 'Текст користувача',
    });
  });
});

test.describe('Recruiter offer view [VIS-01]', () => {
  test.use({ storageState: sessionFile(OWNER) });

  test('sees a preparing offer without any amount or action', async ({
    page,
  }, info) => {
    const name = await seedAtOffer(info, 'офер для рекрутера');
    const api = await as('hr@demo');
    const card = await api.get(`/api/v1/applications/${seeded!.applicationId}`);
    const { version } = (await card.json()) as { version: number };
    const created = await write(
      api,
      `/applications/${seeded!.applicationId}/offer/versions`,
      {
        expectedVersion: version,
        terms: {
          amountMinor: '987600',
          currency: 'USD',
          grossNet: 'NET',
          period: 'MONTH',
          startDate: '2099-03-01',
          probationDays: 90,
        },
      },
    );
    expect(created.status(), await created.text()).toBe(200);
    await api.dispose();
    await openCard(page, seeded!, name);
    await expect(panel(page).getByRole('status')).toHaveText(
      t.states.PREPARING,
    );
    await expect(panel(page).getByRole('button')).toHaveCount(0);
    await expect(panel(page)).not.toContainText(t.fields.amount);
    const read = await readOffer(page);
    expect(read).toMatchObject({ versions: [], actions: [] });
    expect(await page.content()).not.toContain('987600');
    await checkAccessibility(page, info);
  });
});

test.describe('Head HR offer walk [OFFER-02, OFFER-03]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('drafts, forms the letter, marks it sent and records the acceptance', async ({
    page,
  }, info) => {
    template = await ensureTemplate();
    const name = await seedAtOffer(info, 'офер до прийняття');
    await openCard(page, seeded!, name);
    await action(page, t.actions.CREATE).click();
    const create = dialogNamed(page, t.actions.CREATE);
    await create.getByRole('textbox', { name: t.fields.amount }).fill('3 000');
    await create.getByLabel(t.fields.startDate).fill('2099-03-01');
    await create.getByRole('button', { name: submit }).click();
    await expect(create).toHaveCount(0);
    await expect(panel(page)).toContainText(t.errors.letterRequired);

    await action(page, t.actions.FORM_LETTER).click();
    const form = dialogNamed(page, t.actions.FORM_LETTER);
    await expect(form.getByLabel(t.fields.letterDate)).toBeFocused();
    await checkAccessibility(page, info);
    await form
      .getByRole('button', { name: t.actions.FORM_LETTER, exact: true })
      .click();
    await expect(form).toHaveCount(0);
    await expect(panel(page)).toContainText(
      messages.applications.pipeline.message.title,
    );
    const url = page.waitForResponse((response) =>
      response.url().includes('/file-url'),
    );
    await panel(page).getByRole('button', { name: t.actions.download }).click();
    expect((await url).status()).toBe(200);
    await checkAccessibility(page, info);

    await action(page, t.actions.MARK_SENT).click();
    const sent = dialogNamed(page, t.actions.MARK_SENT);
    await checkAccessibility(page, info);
    await sent.getByRole('button', { name: t.actions.MARK_SENT }).click();
    await expect(sent).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.SENT);

    await action(page, t.actions.ACCEPT).click();
    const accept = dialogNamed(page, t.actions.ACCEPT);
    await expect(accept.getByLabel(t.fields.confirmedStartDate)).toHaveValue(
      '2099-03-01',
    );
    await checkAccessibility(page, info);
    await accept.getByRole('button', { name: t.actions.ACCEPT }).click();
    await expect(accept).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.ACCEPTED);
    await expect(panel(page).getByRole('status')).toBeFocused();
    await checkAccessibility(page, info);
  });
});

test.describe('Head HR offer cancellation [OFFER-04, PIPE-06]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('tells the candidate after a replacement and after a rejection', async ({
    page,
  }, info) => {
    template = await ensureTemplate();
    const name = await seedAtOffer(info, 'офер зі скасуванням');
    await stepOffer(seeded!.applicationId, 'letter');
    await sendOffer(seeded!.applicationId);
    await openCard(page, seeded!, name);
    await action(page, t.actions.REPLACE_SENT).click();
    const replace = dialogNamed(page, t.actions.REPLACE_SENT);
    await expect(replace).toContainText(t.notes.replaceSent);
    await replace.getByRole('textbox', { name: t.fields.amount }).fill('3 500');
    await replace.getByRole('button', { name: submit }).click();
    await expect(replace).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.DRAFT);
    await expect(cancelledMessage(page)).toBeVisible();
    await checkAccessibility(page, info);

    await formAndSendOffer(seeded!.applicationId);
    await openHydrated(page, page.url());
    await expect(panel(page).getByRole('status')).toHaveText(t.states.SENT);
    await expect(cancelledMessage(page)).toHaveCount(0);
    await rejectButton(page).click();
    const reject = page.getByRole('alertdialog');
    await reject.getByRole('combobox', { name: close.reason }).click();
    await page.getByRole('option').first().click();
    await reject.getByRole('button', { name: close.rejectConfirm }).click();
    await expect(reject).toHaveCount(0);
    await expect(cancelledMessage(page)).toBeVisible();
    await checkAccessibility(page, info);
  });
});

test.describe('HR offer answer [OFFER-03, D263]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('cannot send, then records the refusal', async ({ page }, info) => {
    template = await ensureTemplate();
    const name = await seedAtOffer(info, 'офер із відмовою');
    await stepOffer(seeded!.applicationId, 'letter');
    await openCard(page, seeded!, name);
    await expect(panel(page)).toContainText(t.notes.headHrOnly);
    await expect(action(page, t.actions.MARK_SENT)).toHaveCount(0);
    await sendOffer(seeded!.applicationId);
    await openHydrated(page, page.url());
    await action(page, t.actions.DECLINE).click();
    const decline = dialogNamed(page, t.actions.DECLINE);
    await decline
      .getByRole('radio', { name: t.declineReasons.SALARY_MISMATCH })
      .click();
    await checkAccessibility(page, info);
    await decline.getByRole('button', { name: t.actions.DECLINE }).click();
    await expect(decline).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toHaveText(t.states.DECLINED);
    await rejectButton(page).click();
    const reject = page.getByRole('alertdialog');
    await expect(
      reject.getByRole('combobox', { name: close.reason }),
    ).toContainText('Невідповідність зарплатних очікувань');
    await reject.getByRole('button', { name: messages.common.cancel }).click();
    await expect(reject).toHaveCount(0);
  });
});
