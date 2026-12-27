import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { applicationSchema } from '../../lib/schemas/application';
import { applicationDetailSchema } from '../../lib/schemas/candidate-card';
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
const notify = messages.applications.pipeline.cancellation.title;
const close = messages.candidates.close;
const moveBack = messages.applications.pipeline.menu.moveBackTo.replace(
  '{stage}',
  messages.candidates.stages.TL_INTERVIEW,
);
const FUTURE = '2030-03-01T12:30:00.000Z';
const CANCELLED =
  'Добрий день! Поліграф 01.03.2030 о 14:30 (за Києвом) скасовано.';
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

async function fillRejection(page: Page) {
  await page
    .getByRole('button', { name: close.reject, exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await dialogOf(page).getByRole('combobox').click();
  await page.getByRole('option').first().click();
  await dialogOf(page).getByRole('textbox').fill('Причина для перевірки');
}

async function confirmRejection(page: Page) {
  await fillRejection(page);
  await dialogOf(page)
    .getByRole('button', { name: close.rejectConfirm, exact: true })
    .click();
}

async function withdraw(page: Page) {
  await page
    .getByRole('button', { name: close.withdraw, exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await dialogOf(page)
    .getByRole('button', { name: close.withdrawConfirm, exact: true })
    .click();
}

async function expectTextOnce(page: Page, name: string) {
  await expect(page.getByRole('heading', { name: notify })).toBeVisible();
  await expect(page.getByText(CANCELLED)).toBeVisible();
  await openCard(page, seeded!, name);
  await expect(page.getByText(CANCELLED)).toHaveCount(0);
}

test('HR gets the cancellation text once after a rejection [POLY-02, D244]', async ({
  page,
}, info) => {
  const name = await seed(info, 'відмова', FUTURE);
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, seeded!, name);
  await confirmRejection(page);
  await expectTextOnce(page, name);
});

async function fillMoveBack(page: Page) {
  await pickMenuItem(page, moveBack);
  await dialogOf(page).getByRole('textbox').fill('Повторна співбесіда');
}

async function keepData(page: Page, command: string) {
  const response = await page.request.get(
    `/api/v1/applications/${seeded!.applicationId}`,
  );
  expect(response.status()).toBe(200);
  const detail = applicationDetailSchema.parse(await response.json());
  const body = applicationSchema.parse({
    id: detail.id,
    candidateId: detail.candidateId,
    vacancyId: detail.vacancy.id,
    verticalId: detail.vacancy.id,
    positionId: null,
    stage: detail.stage,
    ownerId: detail.owner.id,
    sourcerId: detail.owner.id,
    sourceType: 'DIRECT',
    version: detail.version + 1,
    stageEnteredAt: detail.stageEnteredAt,
    createdAt: detail.stageEnteredAt,
  });
  await page.route(`**/applications/${detail.id}/${command}`, (route) =>
    route.fulfill({ json: body }),
  );
}

test.describe('withdrawal recorded by the owner recruiter', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('the actor gets the cancellation text once [POLY-02, D244, SHOT-01..03]', async ({
    page,
  }, info) => {
    let name = '';
    const fresh = async () => {
      await cleanup(seeded);
      name = await seed(info, 'самовідвід', FUTURE);
      return seeded!;
    };
    await freezeGalleryClock(page, { wallClock: true });
    await capture(
      page,
      info,
      'recruiter',
      'polygraph-cancelled',
      fresh,
      async () => {
        await withdraw(page);
        await expect(page.getByText(CANCELLED)).toBeVisible();
        await checkAccessibility(page, info);
      },
      undefined,
      '412',
    );
    await expectTextOnce(page, name);
  });
});

test.describe('move back by the head of HR', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('the text stays until the actor leaves the closed card [POLY-02, D244, SHOT-01..03]', async ({
    page,
  }, info) => {
    const name = await seed(info, 'повернення', FUTURE);
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, seeded!, name);
    await keepData(page, 'move-back');
    await capture(
      page,
      info,
      'head-hr',
      'polygraph-cancelled-dialog',
      seeded!,
      async () => {
        await fillMoveBack(page);
        await dialogOf(page)
          .getByRole('button', { name: moveBack, exact: true })
          .click();
        await expect(page.getByRole('dialog', { name: notify })).toContainText(
          CANCELLED,
        );
        await checkAccessibility(page, info);
      },
      undefined,
      '412',
    );
    await page.unrouteAll();
    await openCard(page, seeded!, name);
    await fillMoveBack(page);
    await dialogOf(page)
      .getByRole('button', { name: moveBack, exact: true })
      .click();
    const notice = page.getByRole('dialog', { name: notify });
    await expect(notice).toContainText(CANCELLED);
    await expect(
      page.getByText(messages.errors.notFoundTitle).first(),
    ).toBeAttached();
    await expect(notice).toContainText(CANCELLED);
    let arrive = () => {};
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await page.route(
      (url) => url.pathname === '/candidates',
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    const requested = page.waitForRequest(
      (request) => new URL(request.url()).pathname === '/candidates',
    );
    await notice
      .getByRole('button', { name: messages.common.close, exact: true })
      .first()
      .click();
    await requested;
    await expect(notice).toContainText(CANCELLED);
    arrive();
    await expect(page).toHaveURL(/\/candidates$/);
    await expect(notice).toHaveCount(0);
  });
});
