import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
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
  pickMenuItem,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.applications.polygraph;
const OWNER = 'recruiter1.gambling@demo';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const STORAGE_PUT = '**/storage/v1/object/upload/sign/polygraph/**';
let seeded: Seeded | null = null;

test.use({ storageState: sessionFile('hr@demo') });
test.beforeEach(async ({ context }) => {
  test.setTimeout(240_000);
  await context.grantPermissions(['local-network-access']);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function seed(info: TestInfo, label: string, scheduled: boolean) {
  const name = candidateName(info, label);
  seeded = await seedApplication(OWNER, name);
  await advance(OWNER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(seeded.applicationId, 'POLYGRAPH');
  await withOwner(
    (sql) => sql`
      insert into app.polygraph (application_id, attempt_no, status, hr_user_id,
        scheduled_at, city, address)
      select ${seeded!.applicationId}, 1, ${scheduled ? 'SCHEDULED' : 'ASSIGNED'}, id,
        ${scheduled ? '2026-11-13T09:00:00.000Z' : null}::timestamptz,
        ${scheduled ? 'Київ' : null}, ${scheduled ? 'вул. Демонстраційна, 14' : null}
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

const region = (page: Page) => page.getByRole('region', { name: t.title });
const action = (page: Page, name: string) =>
  page
    .getByRole('button', { name, exact: true })
    .filter({ visible: true })
    .first();
const inDialog = (page: Page, name: string) =>
  dialogOf(page).getByRole('button', { name, exact: true });
const fileInput = (page: Page) => page.getByTestId('polygraph-file-input');
const pdfFile = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: PDF,
});

async function shot(
  page: Page,
  info: TestInfo,
  series: string,
  role: 'hr' | 'recruiter' | 'head-hr',
  state: string,
  prepare: () => Promise<void>,
) {
  await capture(
    page,
    info,
    role,
    state,
    seeded!,
    async () => {
      await prepare();
      await checkAccessibility(page, info);
    },
    undefined,
    series,
  );
}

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

async function recordResult(page: Page, text: string) {
  await action(page, t.recordResult).click();
  await fileInput(page).setInputFiles(pdfFile('висновок.pdf'));
  await expect(dialogOf(page)).toContainText(t.uploaded);
  await dialogOf(page)
    .getByRole('radio', { name: t.decisions.PASSED, exact: true })
    .click();
  await dialogOf(page).getByRole('textbox').fill(text);
  await submit(page, t.saveResult, 'result');
}

test('the schedule dialog shows an empty place list and field errors [POLY-02, D258, SHOT-01..03]', async ({
  page,
}, info) => {
  const name = await seed(info, 'порожні місця поліграфа', false);
  await page.route('**/api/v1/polygraph-locations**', (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await shot(
    page,
    info,
    '418',
    'hr',
    'polygraph-schedule-no-places',
    async () => {
      await pickMenuItem(page, t.schedule);
      await expect(dialogOf(page)).toContainText(t.noPlaces);
    },
  );
  await shot(page, info, '419', 'hr', 'polygraph-schedule-errors', async () => {
    await pickMenuItem(page, t.schedule);
    await expect(dialogOf(page)).toContainText(t.noPlaces);
    await inDialog(page, t.schedule).click();
    await expect(dialogOf(page)).toContainText(t.cityInvalid);
    await expect(dialogOf(page)).toContainText(t.addressInvalid);
  });
});

test('the result, review, return and retake states are captured [POLY-03, POLY-04, POLY-05, D254, SHOT-01..03]', async ({
  page,
  browser,
}, info) => {
  const name = await seed(info, 'стани висновку поліграфа', true);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);

  await page.route(STORAGE_PUT, () => new Promise<void>(() => {}));
  await shot(
    page,
    info,
    '420',
    'hr',
    'polygraph-result-uploading',
    async () => {
      await action(page, t.recordResult).click();
      await fileInput(page).setInputFiles(pdfFile('висновок-поліграфа.pdf'));
      await expect(dialogOf(page).getByRole('progressbar')).toBeVisible();
    },
  );
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await shot(page, info, '421', 'hr', 'polygraph-result-uploaded', async () => {
    await action(page, t.recordResult).click();
    await fileInput(page).setInputFiles(pdfFile('висновок-поліграфа.pdf'));
    await expect(dialogOf(page)).toContainText(t.uploaded);
    await expect(dialogOf(page)).toContainText('висновок-поліграфа.pdf');
  });
  await shot(
    page,
    info,
    '422',
    'hr',
    'polygraph-result-wrong-file',
    async () => {
      await action(page, t.recordResult).click();
      await fileInput(page).setInputFiles(pdfFile('висновок.docx'));
      await expect(dialogOf(page).getByRole('alert')).toHaveText(t.wrongFile);
    },
  );

  const recruiter = await as(browser, page, OWNER);
  await openCard(recruiter.page, seeded!, name);
  await shot(
    recruiter.page,
    info,
    '423',
    'recruiter',
    'polygraph-awaiting-result',
    async () => {
      await expect(region(recruiter.page).getByRole('status')).toHaveText(
        t.states.AWAITING_RESULT,
      );
    },
  );
  await recruiter.close();

  await openCard(page, seeded!, name);
  await recordResult(page, 'Є розбіжності у відповідях');

  const head = await as(browser, page, 'head.hr@demo');
  await openCard(head.page, seeded!, name);
  await shot(
    head.page,
    info,
    '424',
    'head-hr',
    'polygraph-review-actions',
    async () => {
      for (const label of [t.confirm, t.notConfirm, t.return])
        await expect(action(head.page, label)).toBeVisible();
    },
  );
  await shot(
    head.page,
    info,
    '425',
    'head-hr',
    'polygraph-return-dialog',
    async () => {
      await action(head.page, t.return).click();
      await dialogOf(head.page)
        .getByRole('textbox')
        .fill('Позначено не той результат');
    },
  );
  await openCard(head.page, seeded!, name);
  await action(head.page, t.return).click();
  await dialogOf(head.page)
    .getByRole('textbox')
    .fill('Позначено не той результат');
  await submit(head.page, t.return, 'return');

  await openCard(page, seeded!, name);
  await shot(page, info, '426', 'hr', 'polygraph-result-returned', async () => {
    await expect(region(page).getByRole('status')).toHaveText(
      t.states.RETURNED,
    );
    await expect(region(page)).toContainText('Позначено не той результат');
  });
  await openCard(page, seeded!, name);
  await action(page, t.recordResult).click();
  await expect(dialogOf(page)).toContainText(t.uploaded);
  await submit(page, t.saveResult, 'result');

  await openCard(head.page, seeded!, name);
  await action(head.page, t.notConfirm).click();
  await dialogOf(head.page).getByRole('textbox').fill('Сумнівна якість запису');
  await submit(head.page, t.notConfirm, 'review');
  await shot(
    head.page,
    info,
    '427',
    'head-hr',
    'polygraph-retake-dialog',
    async () => {
      await action(head.page, t.retake).click();
      await expect(dialogOf(head.page)).toContainText(t.retakeNotice);
      await expect(
        dialogOf(head.page).getByRole('radio', { checked: true }),
      ).toBeVisible();
    },
  );
  await head.close();
});
