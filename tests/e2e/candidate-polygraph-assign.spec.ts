import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { polygraphReadSchema } from '../../lib/schemas/polygraph-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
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
  pipelineTrigger,
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.applications.polygraph;
let seeded: Seeded | null = null;

test.use({ storageState: sessionFile('head.hr@demo') });
test.beforeEach(() => test.setTimeout(180_000));
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function seedAttempt(info: TestInfo) {
  const name = candidateName(info, 'призначення HR');
  seeded = await seedApplication('recruiter1.gambling@demo', name);
  await advance(
    'recruiter1.gambling@demo',
    seeded.applicationId,
    'SUBMITTED_TO_TL',
  );
  await placeLate(seeded.applicationId, 'POLYGRAPH');
  await withOwner(
    (sql) => sql`
    insert into app.polygraph (application_id, attempt_no, status, created_at, updated_at)
    values (${seeded!.applicationId}, 1, 'UNASSIGNED',
      '2026-11-16T09:00:00.000Z', '2026-11-16T09:00:00.000Z')`,
  );
  return name;
}

async function read(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph`,
  );
  expect(response.status()).toBe(200);
  return polygraphReadSchema.parse(await response.json());
}

test('Head HR assigns and reassigns the current attempt [POLY-01, D246, D255, SHOT-01..03]', async ({
  page,
}, info) => {
  const name = await seedAttempt(info);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  expect((await read(page)).actions).toContain('ASSIGN');
  const assigneesResponse = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph/assignees`,
  );
  expect(assigneesResponse.status()).toBe(200);
  const { items } = (await assigneesResponse.json()) as {
    items: { id: string; fullName: string }[];
  };
  expect(items.length).toBeGreaterThanOrEqual(2);
  await capture(
    page,
    info,
    'head-hr',
    'polygraph-assign-dialog',
    seeded!,
    async () => {
      await expect(pipelineTrigger(page)).toHaveAccessibleName(
        messages.applications.pipeline.actions.more,
      );
      await pickMenuItem(page, t.assign);
      await expect(dialogOf(page).getByRole('radio')).toHaveCount(items.length);
      await expect(
        dialogOf(page).getByRole('button', { name: t.assign, exact: true }),
      ).toBeDisabled();
      await checkAccessibility(page, info);
    },
    undefined,
    '405',
  );
  await openCard(page, seeded!, name);
  for (const person of items.slice(0, 2)) {
    await pickMenuItem(page, t.assign);
    const dialog = dialogOf(page);
    const before = await read(page);
    if (before.latest?.hrUserId) {
      const current = items.find(
        (item) => item.id === before.latest?.hrUserId,
      )!;
      await expect(
        dialog.getByRole('radio', { name: current.fullName, exact: true }),
      ).toBeChecked();
      await expect(
        dialog.getByRole('button', { name: t.assign, exact: true }),
      ).toBeDisabled();
    }
    await dialog
      .getByRole('radio', { name: person.fullName, exact: true })
      .check();
    const assigned = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response
          .url()
          .endsWith(`/applications/${seeded!.applicationId}/polygraph/assign`),
    );
    await dialog.getByRole('button', { name: t.assign, exact: true }).click();
    const response = await assigned;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).not.toHaveProperty('handover');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('region', { name: t.title })).toContainText(
      person.fullName,
    );
    const after = await read(page);
    expect(after.latest).toMatchObject({
      hrUserId: person.id,
      status: 'ASSIGNED',
      attemptNo: 1,
    });
    expect(after.attempts).toHaveLength(1);
  }
  await capture(
    page,
    info,
    'head-hr',
    'polygraph-reassign-dialog',
    seeded!,
    async () => {
      await pickMenuItem(page, t.assign);
      await expect(
        dialogOf(page).getByRole('radio', {
          name: items[1]!.fullName,
          exact: true,
        }),
      ).toBeChecked();
      await expect(
        dialogOf(page).getByRole('button', { name: t.assign, exact: true }),
      ).toBeDisabled();
    },
    undefined,
    '405',
  );
});

test('Head HR cannot use ordinary reassignment while awaiting review [D246]', async ({
  page,
}, info) => {
  const name = await seedAttempt(info);
  await withOwner(
    (sql) => sql`
    update app.polygraph set status = 'PENDING_REVIEW',
      hr_user_id = (select id from app.app_user where email = 'hr@demo'),
      scheduled_at = '2026-11-16T09:00:00.000Z', city = 'Київ', address = 'Демо-адреса'
    where application_id = ${seeded!.applicationId}`,
  );
  await openCard(page, seeded!, name);
  expect((await read(page)).actions).not.toContain('ASSIGN');
  await pipelineTrigger(page).click();
  await expect(
    page.getByRole('menuitem', { name: t.assign, exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: t.assign, exact: true }),
  ).toHaveCount(0);
});
