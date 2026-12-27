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
const share = messages.applications.pipeline.message;
const noShow = messages.applications.pipeline.interview.noShowCandidate;
let seeded: Seeded | null = null;

test.use({ storageState: sessionFile('hr@demo') });
test.beforeEach(() => test.setTimeout(180_000));
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function seed(info: TestInfo, label: string, scheduledAt: string) {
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
    select ${seeded!.applicationId}, 1, 'SCHEDULED', id, ${scheduledAt}::timestamptz,
      'Київ', 'вул. Демонстраційна, 14'
    from app.app_user where email = 'hr@demo'`,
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

const region = (page: Page) => page.getByRole('region', { name: t.title });

test('HR records a no-show with a required comment [POLY-02, T12b, SHOT-01..03]', async ({
  page,
}, info) => {
  const name = await seed(info, 'неявка', '2026-11-13T09:00:00.000Z');
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  expect((await read(page)).actions).toContain('NO_SHOW');
  expect((await read(page)).message).toBeUndefined();
  await capture(
    page,
    info,
    'hr',
    'polygraph-noshow-dialog',
    seeded!,
    async () => {
      await pickMenuItem(page, noShow);
      await expect(dialogOf(page)).toContainText(
        messages.candidates.close.needComment,
      );
      await expect(
        dialogOf(page).getByRole('button', { name: noShow, exact: true }),
      ).toBeDisabled();
      await checkAccessibility(page, info);
    },
    undefined,
    '407',
  );
  await openCard(page, seeded!, name);
  const opener = region(page).getByRole('button', {
    name: noShow,
    exact: true,
  });
  await opener.click();
  await page.keyboard.press('Escape');
  await expect(dialogOf(page)).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await dialogOf(page).getByRole('textbox').fill('Не вийшов на звʼязок');
  const stored = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/polygraph/no-show'),
  );
  await dialogOf(page)
    .getByRole('button', { name: noShow, exact: true })
    .click();
  expect((await stored).status()).toBe(200);
  await expect(dialogOf(page)).toBeHidden();
  await expect(region(page).getByRole('status')).toHaveText(
    t.states.NEEDS_NEW_TIME,
  );
  await expect(region(page)).toContainText('Не вийшов на звʼязок');
  await expect(opener).toHaveCount(0);
});

test('HR copies the ready message of a future session [POLY-02, D244, D258, SHOT-01..03]', async ({
  page,
  context,
}, info) => {
  const name = await seed(info, 'запрошення', '2030-03-01T12:30:00.000Z');
  const handle = `pg_${seeded!.candidateId.slice(0, 8)}`;
  await withOwner(
    (sql) => sql`
    update app.candidate set telegram = ${`@${handle}`}, telegram_normalized = ${handle}
    where id = ${seeded!.candidateId}`,
  );
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  expect((await read(page)).message?.kind).toBe('INVITATION');
  const open = async () => {
    await region(page).getByRole('button', { name: share.title }).click();
    await expect(region(page)).toContainText(
      'Запрошуємо на поліграф 01.03.2030 о 14:30',
    );
  };
  await capture(
    page,
    info,
    'hr',
    'polygraph-message',
    seeded!,
    async () => {
      await open();
      await checkAccessibility(page, info);
    },
    undefined,
    '408',
  );
  await openCard(page, seeded!, name);
  await open();
  await region(page)
    .getByRole('button', { name: share.copy, exact: true })
    .click();
  await expect(region(page)).toContainText(share.copied);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    'Місце: Київ, вул. Демонстраційна, 14',
  );
  await expect(
    region(page).getByRole('link', { name: share.openTelegram }),
  ).toHaveAttribute('href', `https://t.me/${handle}`);
});
