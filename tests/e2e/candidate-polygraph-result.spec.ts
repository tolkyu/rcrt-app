import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { applicationDetailSchema } from '../../lib/schemas/candidate-card';
import { polygraphPlanningReadSchema } from '../../lib/schemas/polygraph-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  candidateName,
  capture,
  cleanup,
  dialogOf,
  openCard,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.applications.polygraph;
const close = messages.candidates.close;
const PDF = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
let seeded: Seeded | null = null;

test.use({ storageState: sessionFile('hr@demo') });
test.beforeEach(() => test.setTimeout(240_000));
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function seed(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  seeded = await seedApplication('recruiter1.gambling@demo', name);
  await advance(
    'recruiter1.gambling@demo',
    seeded.applicationId,
    'SUBMITTED_TO_TL',
  );
  await placeLate(seeded.applicationId, 'POLYGRAPH');
  await withOwner(
    (sql) => sql`
    insert into app.polygraph (application_id, attempt_no, status, hr_user_id,
      scheduled_at, city, address)
    select ${seeded!.applicationId}, 1, 'SCHEDULED', id,
      '2026-11-13T09:00:00.000Z'::timestamptz, 'Київ', 'вул. Демонстраційна, 14'
    from app.app_user where email = 'hr@demo'`,
  );
  return name;
}

async function as(browser: Browser, page: Page, user: E2EUser) {
  const context = await browser.newContext({
    storageState: sessionFile(user),
    viewport: page.viewportSize(),
  });
  const other = await context.newPage();
  await freezeGalleryClock(other, { wallClock: true });
  return { page: other, close: () => context.close() };
}

async function read(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph?includePlanning=true`,
  );
  expect(response.status()).toBe(200);
  return polygraphPlanningReadSchema.parse(await response.json());
}

async function stage(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}`,
  );
  expect(response.status()).toBe(200);
  return applicationDetailSchema.parse(await response.json()).stage;
}

const region = (page: Page) => page.getByRole('region', { name: t.title });
const action = (page: Page, name: string) =>
  page
    .getByRole('button', { name, exact: true })
    .filter({ visible: true })
    .first();
const inDialog = (page: Page, name: string) =>
  dialogOf(page).getByRole('button', { name, exact: true });
const comment = (page: Page) => dialogOf(page).getByRole('textbox');

async function submit(page: Page, button: string, path: string) {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith(`/polygraph/${path}`),
  );
  await inDialog(page, button).click();
  expect((await saved).status()).toBe(200);
  await expect(dialogOf(page)).toBeHidden();
}

async function uploadPdf(page: Page) {
  await page.getByTestId('polygraph-file-input').setInputFiles({
    name: 'висновок.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(dialogOf(page)).toContainText(t.uploaded);
}

async function recordResult(page: Page, outcome: string, text: string) {
  await action(page, t.recordResult).click();
  await expect(dialogOf(page)).toContainText(t.needFile);
  await uploadPdf(page);
  await dialogOf(page)
    .getByRole('radio', { name: outcome, exact: true })
    .click();
  await comment(page).fill(text);
  await submit(page, t.saveResult, 'result');
}

async function openConclusion(page: Page) {
  const issued = page.waitForResponse((response) =>
    response.url().includes('/file-url?disposition='),
  );
  const popup = page.waitForEvent('popup');
  await region(page)
    .getByRole('button', { name: new RegExp(t.openResult) })
    .first()
    .click();
  expect((await issued).status()).toBe(200);
  await (await popup).close();
}

test('HR result, return, correction and confirmation move the candidate to «Офер» [POLY-03, POLY-04, POLY-05, D254, SHOT-01..03]', async ({
  page,
  browser,
}, info) => {
  const name = await seed(info, 'висновок поліграфа');
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await capture(
    page,
    info,
    'hr',
    'polygraph-result-dialog',
    seeded!,
    async () => {
      await action(page, t.recordResult).click();
      await expect(dialogOf(page)).toContainText(t.needFile);
      await checkAccessibility(page, info);
    },
    undefined,
    '413',
  );
  await openCard(page, seeded!, name);
  await action(page, t.recordResult).click();
  await page.getByTestId('polygraph-file-input').setInputFiles({
    name: 'висновок.docx',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(dialogOf(page)).toContainText(t.wrongFile);
  await page.keyboard.press('Escape');
  await recordResult(page, t.decisions.FAILED, 'Є розбіжності у відповідях');
  await expect(region(page).getByRole('status')).toHaveText(
    t.states.AWAITING_REVIEW,
  );

  const head = await as(browser, page, 'head.hr@demo');
  await openCard(head.page, seeded!, name);
  await openConclusion(head.page);
  await action(head.page, t.return).click();
  await expect(dialogOf(head.page)).toContainText(close.needComment);
  await comment(head.page).fill('Позначено не той результат');
  await submit(head.page, t.return, 'return');
  await expect(region(head.page).getByRole('status')).toHaveText(
    t.states.RETURNED,
  );

  const recruiter = await as(browser, page, 'recruiter1.gambling@demo');
  await openCard(recruiter.page, seeded!, name);
  await expect(region(recruiter.page).getByRole('status')).toHaveText(
    t.states.AWAITING_RESULT,
  );
  await expect(region(recruiter.page)).not.toContainText(
    'Позначено не той результат',
  );
  await expect(region(recruiter.page)).not.toContainText(t.openResult);
  await recruiter.close();

  await openCard(page, seeded!, name);
  await expect(region(page)).toContainText('Позначено не той результат');
  await action(page, t.recordResult).click();
  await expect(dialogOf(page)).toContainText(t.uploaded);
  await expect(comment(page)).toHaveValue('Є розбіжності у відповідях');
  await dialogOf(page)
    .getByRole('radio', { name: t.decisions.PASSED, exact: true })
    .click();
  await comment(page).fill('Розбіжностей немає');
  await submit(page, t.saveResult, 'result');

  await openCard(head.page, seeded!, name);
  await capture(
    head.page,
    info,
    'head-hr',
    'polygraph-review-dialog',
    seeded!,
    async () => {
      await action(head.page, t.confirm).click();
      await expect(dialogOf(head.page)).toContainText(t.confirmPass);
      await checkAccessibility(head.page, info);
    },
    undefined,
    '414',
  );
  await openCard(head.page, seeded!, name);
  await action(head.page, t.confirm).click();
  await submit(head.page, t.confirm, 'review');
  await expect(region(head.page).getByRole('status')).toHaveText(
    t.decisions.PASSED,
  );
  expect(await stage(head.page)).toBe('OFFER');
  await head.close();
});

test('a result that is not confirmed leads to a retake and keeps the first attempt [POLY-05, D183, SHOT-01..03]', async ({
  page,
  browser,
}, info) => {
  const name = await seed(info, 'повторний поліграф');
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await recordResult(page, t.decisions.PASSED, 'Висновок без зауважень');

  const head = await as(browser, page, 'head.hr@demo');
  await openCard(head.page, seeded!, name);
  await action(head.page, t.notConfirm).click();
  await comment(head.page).fill('Сумнівна якість запису');
  await submit(head.page, t.notConfirm, 'review');
  await expect(region(head.page).getByRole('status')).toHaveText(
    t.decisions.NOT_CONFIRMED,
  );
  expect(await stage(head.page)).toBe('POLYGRAPH');
  await expect(action(head.page, close.rejectConfirm)).toBeVisible();
  await action(head.page, t.retake).click();
  await expect(dialogOf(head.page)).toContainText(t.retakeNotice);
  await expect(
    dialogOf(head.page).getByRole('radio', { checked: true }),
  ).toBeVisible();
  await comment(head.page).fill('Призначаємо повторно');
  await submit(head.page, t.retake, 'retake');

  const latest = await read(head.page);
  expect(latest.latest?.attemptNo).toBe(2);
  expect(latest.attempts).toHaveLength(2);
  const first = t.attempt.replace('{number}', '1');
  await capture(
    head.page,
    info,
    'head-hr',
    'polygraph-attempts',
    seeded!,
    async () => {
      await region(head.page)
        .locator('summary')
        .filter({ hasText: first })
        .click();
      await expect(region(head.page)).toContainText('Сумнівна якість запису');
      await checkAccessibility(head.page, info);
    },
    undefined,
    '415',
  );
  await head.close();
});
