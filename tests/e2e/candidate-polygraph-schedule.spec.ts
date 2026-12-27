import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { polygraphPlanningReadSchema } from '../../lib/schemas/polygraph-read';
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
  placeLate,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.applications.polygraph;
let seeded: Seeded | null = null;
let placeId: string | null = null;
test.use({ storageState: sessionFile('hr@demo') });
test.beforeEach(() => test.setTimeout(180_000));
test.afterEach(async () => {
  await cleanup(seeded);
  if (placeId)
    await withOwner(
      (sql) =>
        sql`update app.polygraph_location set is_active = false where id = ${placeId}`,
    );
  seeded = null;
  placeId = null;
});
async function seed(info: TestInfo) {
  const name = candidateName(info, 'планування поліграфа');
  seeded = await seedApplication('recruiter1.gambling@demo', name);
  await advance(
    'recruiter1.gambling@demo',
    seeded.applicationId,
    'SUBMITTED_TO_TL',
  );
  await placeLate(seeded.applicationId, 'POLYGRAPH');
  await withOwner(
    (
      sql,
    ) => sql`insert into app.polygraph (application_id, attempt_no, status, hr_user_id)
    select ${seeded!.applicationId}, 1, 'ASSIGNED', id from app.app_user where email = 'hr@demo'`,
  );
  return name;
}
async function read(page: Page) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}/polygraph?includePlanning=true`,
  );
  expect(response.status()).toBe(200);
  return polygraphPlanningReadSchema.parse(await response.json());
}
const field = (page: Page, name: string) =>
  dialogOf(page).locator(`[name="${name}"]`);
async function submit(page: Page, title: string, status = 200) {
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.url().endsWith('/polygraph/schedule'),
  );
  await dialogOf(page)
    .getByRole('button', { name: title, exact: true })
    .click();
  expect((await saved).status()).toBe(status);
}

test('HR schedules and reschedules in Kyiv time with recoverable validation [POLY-02, D244, D255, D258]', async ({
  page,
}, info) => {
  const name = await seed(info);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await capture(
    page,
    info,
    'hr',
    'polygraph-schedule-dialog',
    seeded!,
    async () => {
      await pickMenuItem(page, t.schedule);
      await field(page, 'city').fill('Київ');
      await field(page, 'address').fill('вул. Демонстраційна, 14');
      await field(page, 'scheduledAt').fill('2030-03-01T14:30');
      await checkAccessibility(page, info);
    },
    undefined,
    '406',
  );
  await openCard(page, seeded!, name);
  await page
    .getByRole('button', { name: t.schedule, exact: true })
    .filter({ visible: true })
    .click();
  await dialogOf(page)
    .getByRole('button', { name: t.schedule, exact: true })
    .click();
  await expect(field(page, 'city')).toBeFocused();
  await expect(dialogOf(page)).toContainText(t.cityInvalid);
  await field(page, 'city').fill('Київ');
  await field(page, 'address').fill('вул. Демонстраційна, 14');
  await field(page, 'scheduledAt').fill('2101-03-01T14:30');
  await dialogOf(page)
    .getByRole('button', { name: t.schedule, exact: true })
    .click();
  await expect(field(page, 'scheduledAt')).toBeFocused();
  await expect(field(page, 'scheduledAt')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(
    dialogOf(page).locator('[id$="-error"]').filter({ hasText: /\S/ }),
  ).not.toHaveCount(0);
  await field(page, 'scheduledAt').fill('2030-03-01T14:30');
  await submit(page, t.schedule);
  await expect(dialogOf(page)).toBeHidden();
  expect((await read(page)).schedule).toMatchObject({
    city: 'Київ',
    address: 'вул. Демонстраційна, 14',
    scheduledAt: '2030-03-01T12:30:00.000Z',
  });
  await expect(page.getByRole('region', { name: t.title })).toContainText(
    '14:30',
  );
  await capture(
    page,
    info,
    'hr',
    'polygraph-reschedule-dialog',
    seeded!,
    async () => {
      await pickMenuItem(page, t.changeTime);
      await expect(field(page, 'scheduledAt')).toHaveValue('2030-03-01T14:30');
      await expect(field(page, 'city')).toHaveValue('Київ');
      await checkAccessibility(page, info);
    },
    undefined,
    '406',
  );
  await openCard(page, seeded!, name);
  await pickMenuItem(page, t.changeTime);
  await submit(page, t.changeTime, 400);
  await expect(dialogOf(page)).toContainText(t.unchanged);
  await field(page, 'scheduledAt').fill('2030-03-02T15:45');
  await submit(page, t.changeTime);
  await expect(dialogOf(page)).toBeHidden();
  expect((await read(page)).schedule?.scheduledAt).toBe(
    '2030-03-02T13:45:00.000Z',
  );
});

test('HR recovers from a disabled place and retains a saved inactive ID [POLY-02, D250]', async ({
  page,
}, info) => {
  const name = await seed(info);
  placeId = randomUUID();
  const placeName = `Тест E2E ${placeId}`;
  await withOwner(
    (sql) =>
      sql`insert into app.polygraph_location (id, name, city, address) values (${placeId}, ${placeName}, 'Львів', 'вул. Тестова, 2')`,
  );
  await openCard(page, seeded!, name);
  await pickMenuItem(page, t.schedule);
  await dialogOf(page).getByRole('combobox').click();
  await page.getByRole('option').filter({ hasText: placeName }).click();
  await expect(field(page, 'city')).toHaveValue('Львів');
  await field(page, 'scheduledAt').fill('2030-03-01T14:30');
  await withOwner(
    (sql) =>
      sql`update app.polygraph_location set is_active = false where id = ${placeId}`,
  );
  await submit(page, t.schedule, 400);
  await expect(dialogOf(page)).toContainText(t.placeUnavailable);
  await expect(dialogOf(page).getByRole('combobox')).toBeFocused();
  await expect(field(page, 'address')).toHaveValue('вул. Тестова, 2');
  await dialogOf(page)
    .getByRole('button', { name: messages.common.comboboxClear, exact: true })
    .click();
  await submit(page, t.schedule);
  await expect(dialogOf(page)).toBeHidden();
  expect((await read(page)).schedule?.locationId).toBeNull();
  await withOwner(
    (sql) =>
      sql`update app.polygraph set location_id = ${placeId} where application_id = ${seeded!.applicationId}`,
  );
  await openCard(page, seeded!, name);
  await pickMenuItem(page, t.changeTime);
  await expect(dialogOf(page).getByRole('combobox')).toHaveValue(
    t.savedLocation,
  );
  await field(page, 'scheduledAt').fill('2030-03-02T14:30');
  await submit(page, t.changeTime);
  await expect(dialogOf(page)).toBeHidden();
  expect((await read(page)).schedule?.locationId).toBe(placeId);
});
