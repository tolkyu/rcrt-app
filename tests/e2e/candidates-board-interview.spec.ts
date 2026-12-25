import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  viewportOf,
} from './screens';
import {
  acceptAsTeamLead,
  advance,
  candidateName,
  cleanup,
  copy,
  dialogOf,
  MEET,
  scheduleInterview,
  seedApplication,
  toast,
  VACANCY,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const VASYL = 'vasyl.tl@demo';
const BOARD = `/candidates/board?vacancy=${VACANCY}`;
const FUTURE = '2030-01-15T13:00:00Z';
const STARTED = '2026-11-16T07:00:00Z';
const FEEDBACK = 'Сильний досвід у Facebook Ads, відповіді чіткі.';
const stages = messages.candidates.stages;

const seeded: Seeded[] = [];

test.beforeEach(async () => {
  test.setTimeout(240_000);
  await resetRateLimits();
});
test.afterEach(async () => {
  for (const item of seeded.splice(0)) await cleanup(item);
  await resetRateLimits();
});

async function accepted(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  const item = await seedApplication(RECRUITER, name);
  seeded.push(item);
  await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
  await acceptAsTeamLead(item.applicationId);
  return { ...item, name };
}

const backdate = (applicationId: string) =>
  withOwner(
    (sql) => sql`
      update app.interview
      set scheduled_at = ${STARTED}
      where application_id = ${applicationId} and kind = 'TL_INTERVIEW'
        and status in ('SCHEDULED', 'RESCHEDULE_PENDING')`,
  );

const cardOf = (page: Page, item: Seeded) =>
  page.locator(`[data-board-card="${item.applicationId}"]`);
const inColumn = (page: Page, item: Seeded, stage: keyof typeof stages) =>
  page.locator(
    `[data-board-column="${stage}"] [data-board-card="${item.applicationId}"]`,
  );

async function openBoard(page: Page, stage: keyof typeof stages) {
  await openHydrated(page, `${BOARD}&stage=${stage}`);
  await expect(
    page.locator(`[data-board-column="${stage}"]`).first(),
  ).toBeAttached();
}

async function openMenu(page: Page, item: Seeded) {
  await cardOf(page, item)
    .locator('[data-card-more] button')
    .filter({ visible: true })
    .click();
}

const entry = (page: Page, name: string) =>
  page
    .getByRole('menuitem', { name })
    .or(page.getByRole('dialog').getByRole('button', { name }));

const inDialog = (page: Page, name: string) =>
  dialogOf(page).getByRole('button', { name, exact: true });
const fieldIn = (page: Page, label: string) =>
  dialogOf(page).getByLabel(new RegExp(`^${label}`));

async function shot(
  page: Page,
  info: TestInfo,
  name: string,
  prepare: () => Promise<void>,
) {
  await forEachTheme(page, async (theme) => {
    await prepare();
    await expectNoWallClock(page);
    await captureScreen(
      page,
      info,
      `${name}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      { deviceViewport: true },
    );
    await page.keyboard.press('Escape');
  });
}

test.describe('recruiter board at the interview [PIPE-08, RESCH-01, UI-05]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('schedules from the menu, explains an early result and records it after the start', async ({
    page,
  }, info) => {
    const item = await accepted(info, 'співбесіда з дошки');
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page, 'SUBMITTED_TO_TL');
    const schedule = async () => {
      await openMenu(page, item);
      await entry(page, stages.TL_INTERVIEW).click();
      await fieldIn(page, copy.schedule.scheduledAt).fill('2030-01-15T15:00');
      await fieldIn(page, copy.start.meetUrl).fill(MEET);
    };
    await shot(page, info, '340-recruiter-board-schedule-dialog', async () => {
      await openBoard(page, 'SUBMITTED_TO_TL');
      await schedule();
    });
    await openBoard(page, 'SUBMITTED_TO_TL');
    await schedule();
    await checkAccessibility(page, info);
    await inDialog(page, copy.schedule.title).click();
    await expect(inColumn(page, item, 'TL_INTERVIEW')).toHaveCount(1);
    await expect(
      cardOf(page, item).locator('[data-board-interview]'),
    ).toHaveText('15.01, 15:00');

    await shot(page, info, '341-recruiter-board-interview-card', async () => {
      await openBoard(page, 'TL_INTERVIEW');
      await expect(cardOf(page, item)).toBeVisible();
    });
    await shot(page, info, '342-recruiter-board-result-refused', async () => {
      await openBoard(page, 'TL_INTERVIEW');
      await openMenu(page, item);
      await expect(page.getByText(copy.error.notHeld)).toBeVisible();
    });

    await backdate(item.applicationId);
    const pass = async () => {
      await openBoard(page, 'TL_INTERVIEW');
      await openMenu(page, item);
      await entry(page, stages.POLYGRAPH).click();
      await fieldIn(page, copy.interview.feedback).fill(FEEDBACK);
    };
    await shot(page, info, '343-recruiter-board-pass-dialog', pass);
    await pass();
    await inDialog(page, copy.interview.pass).click();
    await expect(toast(page, copy.interview.passed)).toBeVisible();
    await expect(inColumn(page, item, 'POLYGRAPH')).toHaveCount(1);
  });
});

test.describe('head recruiter board at the interview [PIPE-05, PIPE-06]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('moves the candidate back to the Team Lead with a reason', async ({
    page,
  }, info) => {
    const item = await accepted(info, 'повернення з дошки');
    await scheduleInterview(HEAD, item.applicationId, FUTURE);
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page, 'TL_INTERVIEW');
    await openMenu(page, item);
    await entry(page, stages.SUBMITTED_TO_TL).click();
    await fieldIn(page, copy.moveBack.comment).fill('Уточнити досвід');
    await inDialog(
      page,
      copy.menu.moveBackTo.replace('{stage}', stages.SUBMITTED_TO_TL),
    ).click();
    await expect(inColumn(page, item, 'SUBMITTED_TO_TL')).toHaveCount(1);
    await expect(cardOf(page, item)).toContainText(copy.status.accepted);
  });
});

test.describe('Team Lead at the interview [PIPE-08, UI-01]', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('records the result from the phone task and from the board card', async ({
    page,
  }, info) => {
    const item = await accepted(info, 'результат тімліда');
    await scheduleInterview(HEAD, item.applicationId, FUTURE);
    await backdate(item.applicationId);
    await freezeGalleryClock(page, { wallClock: true });
    if (viewportOf(info) === 'mobile') {
      await openHydrated(page, '/home');
      const row = page.getByRole('listitem').filter({ hasText: item.name });
      await row
        .getByRole('button', { name: copy.interview.pass, exact: true })
        .click();
      await expect(fieldIn(page, copy.interview.feedback)).toBeVisible();
      await inDialog(page, messages.common.cancel).click();
      await expect(dialogOf(page)).toBeHidden();
    }
    await shot(page, info, '344-team-lead-board-interview', async () => {
      await openBoard(page, 'TL_INTERVIEW');
      await expect(cardOf(page, item)).toBeVisible();
    });
    await openBoard(page, 'TL_INTERVIEW');
    await checkAccessibility(page, info);
    await cardOf(page, item)
      .getByRole('button', { name: copy.interview.pass, exact: true })
      .click();
    await fieldIn(page, copy.interview.feedback).fill(FEEDBACK);
    await inDialog(page, copy.interview.pass).click();
    await expect(toast(page, copy.interview.passed)).toBeVisible();
    await expect(inColumn(page, item, 'POLYGRAPH')).toHaveCount(1);
  });
});
