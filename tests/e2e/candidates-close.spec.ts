import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import {
  E2E_ORIGIN,
  MUTATION_HEADERS,
  sessionFile,
} from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { chooseOption } from '../support/select';
import {
  captureScreen,
  expectCvSettled,
  expectNoWallClock,
  viewportOf,
} from './screens';
import { pickMenuItem, pipelineTrigger } from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const t = messages.candidates.close;
const share = messages.candidates.share;
const shareName = messages.candidates.actions.share;
const HEAD = 'head.recruiter.gambling@demo';
const IHOR = demoCandidateId('ihor-bondarenko');
const OLENA = demoCandidateId('olena-shevchuk');
const VACANCY = demoVacancyId('vasyl-facebook-senior');
const NAME = 'Соломія Гнатюк';

const shot = async (
  page: Page,
  info: TestInfo,
  state: string,
  theme: string,
) => {
  await expectNoWallClock(page);
  await expectCvSettled(page);
  await captureScreen(
    page,
    info,
    `116-head-recruiter-candidate-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const rejectButton = (page: Page) =>
  page.getByRole('button', { name: t.reject, exact: true });
const withdrawButton = (page: Page) =>
  page.getByRole('button', { name: t.withdraw, exact: true });
const closeEntry = (page: Page, kind: 'reject' | 'withdraw') =>
  onPhone(page)
    ? pipelineTrigger(page)
    : kind === 'reject'
      ? rejectButton(page)
      : withdrawButton(page);
const startClose = async (page: Page, kind: 'reject' | 'withdraw') => {
  if (onPhone(page)) await pickMenuItem(page, t[kind]);
  else await closeEntry(page, kind).click();
};
const shareButton = (page: Page) =>
  page.getByRole('button', { name: shareName, exact: true });
const dialogOf = (page: Page) => page.getByRole('alertdialog');
const toast = (page: Page, text: string) =>
  page.locator('[data-slot="toast"]').filter({ hasText: text });
const heading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: NAME });

const mutation = () => ({
  ...MUTATION_HEADERS,
  'idempotency-key': randomUUID(),
});

test.describe('close an application at NEW: head recruiter [STORY-CAND-03-4, D142, D158, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let candidateId = '';
  let applicationId = '';

  test.beforeEach(async ({ page }) => {
    await resetRateLimits();
    const verticals = (await (
      await page.request.get('/api/v1/verticals')
    ).json()) as { items: { id: string; name: string }[] };
    const created = await page.request.post('/api/v1/candidates', {
      headers: mutation(),
      data: {
        verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!
          .id,
        fullName: NAME,
        sourceChannel: 'DJINNI',
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    candidateId = ((await created.json()) as { id: string }).id;
    const added = await page.request.post('/api/v1/applications', {
      headers: mutation(),
      data: { candidateId, vacancyId: VACANCY },
    });
    expect(added.status(), await added.text()).toBe(201);
    applicationId = ((await added.json()) as { id: string }).id;
  });

  test.afterEach(async ({ page }) => {
    await resetRateLimits();
    await page.request.post(`/api/v1/applications/${applicationId}/withdraw`, {
      headers: mutation(),
      data: { expectedVersion: 1 },
    });
    const card = (await (
      await page.request.get(`/api/v1/candidates/${candidateId}`)
    ).json()) as { version: number };
    const removed = await page.request.post(
      `/api/v1/candidates/${candidateId}/delete`,
      {
        headers: mutation(),
        data: {
          expectedVersion: card.version,
          reason: 'Прибирання після тесту',
        },
      },
    );
    expect(removed.status(), await removed.text()).toBe(200);
  });

  test('rejects with a reason, returns focus on cancel and moves the candidate to the reserve', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${candidateId}`);
    await expect(closeEntry(page, 'reject')).toBeVisible();
    await expect(closeEntry(page, 'withdraw')).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'close-new', 'light');

    await startClose(page, 'reject');
    const dialog = dialogOf(page);
    await expect(
      dialog.getByRole('heading', { name: t.rejectTitle }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(closeEntry(page, 'reject')).toBeFocused();

    await startClose(page, 'reject');
    const confirm = dialog.getByRole('button', { name: t.rejectConfirm });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await chooseOption(page, dialog.getByRole('combobox'), 'Інше');
    await expect(dialog.getByText(t.needComment)).toBeVisible();
    await dialog.getByRole('textbox').fill('Не виходить на звʼязок');
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'reject-dialog', 'light');

    await confirm.click();
    await expect(toast(page, t.rejected)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(rejectButton(page)).toHaveCount(0);
    await expect(withdrawButton(page)).toHaveCount(0);
    await expect(pipelineTrigger(page)).toHaveCount(0);
    await expect(heading(page)).toBeFocused();
    await expect(
      page.getByText(messages.candidates.card.status.pool).first(),
    ).toBeVisible();
  });

  test('keeps refused characters on the comment field and sends nothing', async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/applications/'))
        if (request.method() !== 'GET') sent.push(request.url());
    });
    await openHydrated(page, `/candidates/${candidateId}`);
    await startClose(page, 'withdraw');
    const dialog = dialogOf(page);
    const field = dialog.getByRole('textbox');
    const confirm = dialog.getByRole('button', { name: t.withdrawConfirm });
    for (const [label, character] of [
      ['zero-width space', '\u200B'],
      ['bidi override', '\u202E'],
      ['control character', '\u0007'],
      ['byte order mark', '\uFEFF'],
    ] as const) {
      const text = `Причина${character}тут`;
      await field.fill(text);
      await confirm.click();
      await expect(field, label).toHaveAttribute('aria-invalid', 'true');
      await expect(field, label).toBeFocused();
      await expect(field, label).toHaveValue(text);
      await expect(dialog, label).toContainText(messages.common.invalidChars);
    }
    expect(sent).toEqual([]);
    await field.fill('Причина тут');
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('records a withdrawal, and explains a lost race and refreshes the card', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${candidateId}`);
    await startClose(page, 'withdraw');
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: t.withdrawConfirm });
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'withdraw-dialog', 'light');

    const other = await page.request.post(
      `/api/v1/applications/${applicationId}/withdraw`,
      { headers: mutation(), data: { expectedVersion: 1 } },
    );
    expect(other.status(), await other.text()).toBe(200);
    const privateDraft = `${NAME} ${t.comment}`;
    await dialog.getByRole('textbox').fill(privateDraft);
    const staleResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/applications/${applicationId}/withdraw`) &&
        response.request().method() === 'POST',
    );
    await confirm.click();
    expect((await staleResponse).status()).toBe(409);
    const feedback = page.getByRole('alertdialog', { name: t.withdrawTitle });
    await expect(feedback.getByText(t.error.stale)).toBeVisible();
    await expect(
      feedback.getByRole('button', { name: t.withdrawConfirm, exact: true }),
    ).toHaveCount(0);
    await expect(feedback.getByRole('textbox')).toHaveCount(0);
    await expect(feedback.getByRole('combobox')).toHaveCount(0);
    await expect(
      feedback.getByRole('button', {
        name: messages.common.retry,
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(feedback).not.toContainText(privateDraft);
    await expect(page.locator('[data-close-action="withdraw"]')).toHaveCount(0);
    await checkAccessibility(page, info);
    await shot(page, info, 'withdraw-stale', 'light');
    await feedback
      .getByRole('button', { name: messages.common.close, exact: true })
      .click();
    await expect(feedback).toHaveCount(0);
    await expect(heading(page)).toBeFocused();
  });

  test('shows the reject dialog in the dark theme', async ({ page }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${candidateId}`);
    await page
      .context()
      .addCookies([
        { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
      ]);
    await openHydrated(page, `/candidates/${candidateId}`);
    await startClose(page, 'reject');
    await chooseOption(page, dialogOf(page).getByRole('combobox'), 'Інше');
    await checkAccessibility(page, info);
    await shot(page, info, 'reject-dialog', 'dark');
  });
});

test.describe('close an application: who sees the actions [STORY-CAND-03-4]', () => {
  test.describe('recruiter owner at NEW', () => {
    test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

    test('gets both actions', async ({ page }) => {
      await openHydrated(page, `/candidates/${OLENA}`);
      if (onPhone(page)) {
        await pipelineTrigger(page).click();
        await expect(
          page.getByRole('dialog').getByRole('button', { name: t.reject }),
        ).toBeVisible();
        await expect(
          page.getByRole('dialog').getByRole('button', { name: t.withdraw }),
        ).toBeVisible();
      } else {
        await expect(rejectButton(page)).toBeVisible();
        await expect(withdrawButton(page)).toBeVisible();
      }
    });
  });

  for (const email of [
    'recruiter1.gambling@demo',
    'hr@demo',
    'vasyl.tl@demo',
  ] as const)
    test.describe(`${email} at probation`, () => {
      test.use({ storageState: sessionFile(email) });

      test('gets no close action and can share', async ({ page }) => {
        await openHydrated(page, `/candidates/${IHOR}`);
        await expect(shareButton(page)).toBeVisible();
        await expect(rejectButton(page)).toHaveCount(0);
        await expect(withdrawButton(page)).toHaveCount(0);
      });
    });
});

test.describe('share a candidate [STORY-UI-09-2]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('copies the card address without any query', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openHydrated(page, `/candidates/${IHOR}?app=${randomUUID()}&q=x`);
    await shareButton(page).dblclick();
    await expect(toast(page, share.copied)).toHaveCount(1);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${E2E_ORIGIN}/candidates/${IHOR}`,
    );
  });

  test('offers the address for a manual copy when the clipboard refuses, and returns focus', async ({
    page,
  }, info) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
    });
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${IHOR}`);
    await shareButton(page).click();
    const field = page.getByRole('textbox', { name: share.linkLabel });
    await expect(field).toHaveValue(`${E2E_ORIGIN}/candidates/${IHOR}`);
    await checkAccessibility(page, info);
    await expectCvSettled(page);
    await captureScreen(
      page,
      info,
      `116-hr-candidate-share-failed-${viewportOf(info)}-light.png`,
      'phase-2',
    );
    await page
      .getByRole('button', { name: messages.common.close, exact: true })
      .click();
    await expect(field).toHaveCount(0);
    await expect(shareButton(page)).toBeFocused();
  });
});
