import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { applicationDetailSchema } from '../../lib/schemas/candidate-card';
import { polygraphPlanningReadSchema } from '../../lib/schemas/polygraph-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import {
  MUTATION_HEADERS,
  sessionFile,
  type E2EUser,
} from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import { addTeamFixture, type TeamFixture } from '../support/vacancy-team-db';
import { freezeGalleryClock } from './support/vacancy-gallery';
import {
  advance,
  candidateName,
  capture,
  cleanup,
  copy,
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
let vacancy: TeamFixture | null = null;

test.use({ storageState: sessionFile('hr@demo') });
test.beforeEach(async ({ context }) => {
  test.setTimeout(240_000);
  await context.grantPermissions(['local-network-access']);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
  if (vacancy) {
    const { id } = vacancy;
    await withOwner(
      (sql) => sql`
        update app.vacancy
        set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
        where id = ${id}`,
    );
  }
  vacancy = null;
});

async function seed(info: TestInfo, label: string, vacancyId?: string) {
  const name = candidateName(info, label);
  seeded = await seedApplication('recruiter1.gambling@demo', name, vacancyId);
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

async function detail(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}`,
  );
  expect(response.status()).toBe(200);
  return applicationDetailSchema.parse(await response.json());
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
  await expect(region(page).getByRole('status')).toBeFocused();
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
  expect((await detail(head.page)).stage).toBe('OFFER');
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
  expect((await detail(head.page)).stage).toBe('POLYGRAPH');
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

const fileInput = (page: Page) => page.getByTestId('polygraph-file-input');
const pdfFile = (name: string, buffer: Buffer = PDF) => ({
  name,
  mimeType: 'application/pdf',
  buffer,
});
const STORAGE_PUT = '**/storage/v1/object/upload/sign/polygraph/**';

async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const box of await dialogOf(page).all())
    expect(
      await box.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
}

test('the upload refuses a wrong file and recovers from cancel and a lost connection [POLY-03]', async ({
  page,
}, info) => {
  const name = await seed(info, 'завантаження висновку');
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await action(page, t.recordResult).click();
  const upload = inDialog(page, t.upload);
  const cancel = dialogOf(page)
    .getByRole('group', { name: t.pdf })
    .getByRole('button', { name: messages.common.cancel, exact: true });
  const retry = inDialog(page, messages.common.retry);
  const outcome = dialogOf(page).getByRole('radio', {
    name: t.decisions.PASSED,
    exact: true,
  });
  await expect(upload).toBeFocused();
  await comment(page).fill('Чернетка коментаря');
  await outcome.click();

  await fileInput(page).setInputFiles(
    pdfFile('перейменований.pdf', Buffer.from('це не PDF, а звичайний текст')),
  );
  await expect(dialogOf(page).getByRole('alert')).toHaveText(t.wrongFile);
  await expect(dialogOf(page)).not.toContainText(t.uploaded);
  await fileInput(page).setInputFiles(
    pdfFile(
      'великий.pdf',
      Buffer.concat([PDF, Buffer.alloc(15 * 1024 * 1024)]),
    ),
  );
  await expect(dialogOf(page).getByRole('alert')).toHaveText(t.wrongFile);

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(STORAGE_PUT, async (route) => {
    await held;
    await route.abort().catch(() => undefined);
  });
  await fileInput(page).setInputFiles(pdfFile('довгий-висновок-поліграфа.pdf'));
  await expect(dialogOf(page).getByRole('progressbar')).toBeVisible();
  await cancel.click();
  await expect(dialogOf(page).getByRole('progressbar')).toBeHidden();
  await expect(upload).toBeFocused();
  await expect(dialogOf(page)).not.toContainText(t.uploaded);
  release();
  await page.unrouteAll({ behavior: 'wait' });

  await page.context().setOffline(true);
  await fileInput(page).setInputFiles(pdfFile('висновок.pdf'));
  await expect(dialogOf(page).getByRole('alert')).toBeVisible();
  await expect(retry).toBeFocused();
  await expect(comment(page)).toHaveValue('Чернетка коментаря');
  await expect(outcome).toBeChecked();
  await page.context().setOffline(false);
  await retry.click();
  await expect(dialogOf(page)).toContainText(t.uploaded);
  await expect(
    dialogOf(page).getByRole('radio', {
      name: t.decisions.PASSED,
      exact: true,
    }),
  ).toBeFocused();

  const size = page.viewportSize()!;
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: size.height });
    await expectNoOverflow(page);
  }
  await page.setViewportSize(size);
  await submit(page, t.saveResult, 'result');
});

async function setVacancyStatus(status: 'OPEN' | 'ON_HOLD' | 'FILLED') {
  const { id } = vacancy!;
  await withOwner(
    (sql) => sql`
      update app.vacancy
      set status = ${status},
        closed_at = ${status === 'FILLED' ? '2026-11-13T09:00:00.000Z' : null}::timestamptz
      where id = ${id}`,
  );
}

async function fileStatus(page: Page, resultId: string) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph/results/${resultId}/file-url?disposition=inline`,
  );
  return response.status();
}

test('roles, a closed vacancy, a corrected file and the rejection [POLY-04, POLY-05, D242, D243, D254]', async ({
  page,
  browser,
}, info) => {
  vacancy = await addTeamFixture({
    title: `Медіабаєр — поліграф ${info.project.name}`,
    status: 'OPEN',
    teamLead: 'vasyl.tl@demo',
    recruiters: ['recruiter1.gambling@demo'],
  });
  const name = await seed(info, 'ролі поліграфа', vacancy.id);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  const hrNote = 'Прихований коментар HR';
  await recordResult(page, t.decisions.PASSED, hrNote);

  const head = await as(browser, page, 'head.hr@demo');
  await openCard(head.page, seeded!, name);
  const firstResult = (await read(head.page)).latest!.revisions![0]!.id;
  const issued = head.page.waitForResponse((response) =>
    response.url().includes('/file-url?disposition='),
  );
  const popup = head.page.waitForEvent('popup');
  await region(head.page)
    .getByRole('button', { name: new RegExp(t.openResult) })
    .click();
  const signed = (await (await issued).json()) as { url: string };
  const stored = await head.page.request.get(signed.url);
  expect(stored.headers()['content-type']).toBe('application/pdf');
  expect(await stored.body()).toEqual(PDF);
  await (await popup).close();

  for (const user of [
    'recruiter1.gambling@demo',
    'head.recruiter.gambling@demo',
    'vasyl.tl@demo',
  ] as const) {
    const reader = await as(browser, page, user);
    await openCard(reader.page, seeded!, name);
    await expect(region(reader.page).getByRole('status')).toHaveText(
      t.states.AWAITING_REVIEW,
    );
    for (const hidden of [hrNote, t.openResult, t.decisions.PASSED])
      await expect(region(reader.page)).not.toContainText(hidden);
    const projected = JSON.stringify(await read(reader.page));
    expect(projected).not.toContain(hrNote);
    expect(projected).not.toContain(firstResult);
    expect(await fileStatus(reader.page, firstResult)).toBe(404);
    await reader.close();
  }
  for (const [user, status] of [
    ['admin@demo', 200],
    ['finance@demo', 404],
    ['recruiter.crypto@demo', 404],
  ] as const) {
    const reader = await as(browser, page, user);
    expect(await fileStatus(reader.page, firstResult), user).toBe(status);
    await reader.close();
  }

  await action(head.page, t.confirm).click();
  await setVacancyStatus('ON_HOLD');
  await inDialog(head.page, t.confirm).click();
  await expect(head.page.getByText(copy.error.onHold).first()).toBeVisible();
  await setVacancyStatus('FILLED');
  await openCard(head.page, seeded!, name);
  await expect(action(head.page, t.return)).toBeVisible();
  await expect(action(head.page, t.confirm)).toBeHidden();
  const { version } = await detail(head.page);
  const refused = await head.page.request.post(
    `/api/v1/applications/${seeded!.applicationId}/polygraph/review`,
    {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: {
        expectedVersion: version,
        decision: 'CONFIRM',
      },
    },
  );
  expect(refused.status()).toBe(409);
  expect(await refused.text()).toContain('VACANCY_NOT_OPEN');
  await action(head.page, t.return).click();
  await comment(head.page).fill('Замініть файл');
  await submit(head.page, t.return, 'return');
  await setVacancyStatus('OPEN');

  await openCard(page, seeded!, name);
  await action(page, t.recordResult).click();
  await fileInput(page).setInputFiles(pdfFile('виправлений.pdf'));
  await expect(dialogOf(page)).toContainText('виправлений.pdf');
  await dialogOf(page)
    .getByRole('radio', { name: t.decisions.FAILED, exact: true })
    .click();
  await submit(page, t.saveResult, 'result');
  await expect(
    region(page).getByRole('button', { name: new RegExp(t.openResult) }),
  ).toHaveCount(2);

  await openCard(head.page, seeded!, name);
  await action(head.page, t.confirm).click();
  await submit(head.page, t.confirm, 'review');
  await expect(region(head.page).getByRole('status')).toHaveText(
    t.decisions.FAILED,
  );
  const size = head.page.viewportSize()!;
  for (const width of [320, 390]) {
    await head.page.setViewportSize({ width, height: size.height });
    await expectNoOverflow(head.page);
  }
  await head.page.setViewportSize(size);
  await action(head.page, close.rejectConfirm).click();
  await expect(dialogOf(head.page)).toContainText(close.polygraphFailed);
  await comment(head.page).fill('Не пройшов перевірку');
  await submit(head.page, close.rejectConfirm, 'reject');
  await expect(head.page.getByText(close.rejected).first()).toBeVisible();
  expect((await detail(head.page)).stage).toBe('REJECTED');
  await expect(
    region(head.page).getByRole('button', { name: new RegExp(t.openResult) }),
  ).toHaveCount(2);
  await head.close();

  for (const user of [
    'recruiter1.gambling@demo',
    'head.recruiter.gambling@demo',
    'vasyl.tl@demo',
  ] as const) {
    const reader = await as(browser, page, user);
    await openCard(reader.page, seeded!, name);
    await expect(region(reader.page)).toContainText(t.decisions.FAILED);
    for (const hidden of [hrNote, t.openResult, 'Не пройшов перевірку'])
      await expect(region(reader.page)).not.toContainText(hidden);
    await reader.close();
  }
  const admin = await as(browser, page, 'admin@demo');
  await openCard(admin.page, seeded!, name);
  await expect(
    region(admin.page).getByRole('button', { name: new RegExp(t.openResult) }),
  ).toHaveCount(2);
  await admin.close();
});
