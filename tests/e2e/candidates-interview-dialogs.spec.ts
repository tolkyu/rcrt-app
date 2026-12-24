import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { withOwner } from '../support/vacancy-request-db';
import { addTeamFixture, type TeamFixture } from '../support/vacancy-team-db';
import {
  acceptAsTeamLead,
  advance,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  dialogOf,
  MEET,
  openCard,
  pickMenuItem,
  scheduleInterview,
  seedApplication,
  status,
  toast,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const VASYL = 'vasyl.tl@demo';
const FUTURE = '2030-01-15T13:00:00Z';
const STARTED = '2026-11-16T09:00:00Z';
const FEEDBACK = 'Сильний досвід у Facebook Ads, відповіді чіткі.';

const seeded: Seeded[] = [];
const vacancies: TeamFixture[] = [];

test.beforeEach(async () => {
  test.setTimeout(300_000);
  await resetRateLimits();
});
test.afterEach(async () => {
  for (const item of seeded.splice(0)) await cleanup(item);
  for (const vacancy of vacancies.splice(0))
    await withOwner(
      (sql) => sql`
        update app.vacancy
        set deleted_at = now(), deleted_by = created_by, delete_reason = 'E2E cleanup'
        where id = ${vacancy.id}`,
    );
  await resetRateLimits();
});

async function seed(info: TestInfo, label: string, vacancyId?: string) {
  const name = candidateName(info, label);
  const item = await seedApplication(RECRUITER, name, vacancyId);
  seeded.push(item);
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

async function scheduled(
  info: TestInfo,
  label: string,
  startsAt: 'future' | 'started',
  vacancyId?: string,
) {
  const item = await seed(info, label, vacancyId);
  await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
  await acceptAsTeamLead(item.applicationId);
  await scheduleInterview(HEAD, item.applicationId, FUTURE);
  if (startsAt === 'started') await backdate(item.applicationId);
  return item;
}

async function start(
  page: Page,
  item: Awaited<ReturnType<typeof seed>>,
  expected: string,
) {
  await freezeGalleryClock(page, { wallClock: true });
  await openCard(page, item, item.name);
  await expect(status(page)).toContainText(expected);
}

const confirmIn = (page: Page, name: string) =>
  dialogOf(page).getByRole('button', { name, exact: true });
const fieldIn = (page: Page, label: string) =>
  dialogOf(page).getByLabel(new RegExp(`^${label}`));
const planned = copy.status.interviewAt.split('{at}')[0]!;

const shot = (
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  item: Seeded,
  prepare?: Parameters<typeof capture>[5],
) => capture(page, info, role, state, item, prepare, undefined, '322');

async function asUser(page: Page, user: E2EUser) {
  await page.context().clearCookies();
  const state = JSON.parse(readFileSync(sessionFile(user), 'utf8')) as {
    cookies: Parameters<ReturnType<Page['context']>['addCookies']>[0];
  };
  await page.context().addCookies(state.cookies);
}

test.describe('recruiter owner after the start [PIPE-07, PIPE-09, RESCH-05]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('records «Passed» for the Team Lead', async ({ page }, info) => {
    const item = await scheduled(info, 'результат пройдено', 'started');
    await start(page, item, planned);
    await expect(button(page, copy.interview.pass)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'recruiter', 'interview-started', item);

    const prepare = async () => {
      await button(page, copy.interview.pass).click();
      await fieldIn(page, copy.interview.feedback).fill('коротко');
      await fieldIn(page, copy.interview.feedback).blur();
      await expect(
        dialogOf(page).getByText(copy.interview.feedbackInvalid).first(),
      ).toBeVisible();
    };
    await shot(page, info, 'recruiter', 'pass-dialog', item, prepare);

    await openCard(page, item, item.name);
    await button(page, copy.interview.pass).click();
    await expect(dialogOf(page).getByTestId('on-behalf-banner')).toContainText(
      'Василь Мороз',
    );
    await fieldIn(page, copy.interview.feedback).fill(FEEDBACK);
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.pass).click();
    await expect(toast(page, copy.interview.passed)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(status(page)).toContainText(copy.status.interviewPassed);
    await expect(status(page)).toContainText(copy.status.onBehalfOfLead);
    await shot(page, info, 'recruiter', 'interview-passed', item, async () => {
      await page.getByText(copy.interview.feedback, { exact: true }).click();
    });
  });

  test('marks a candidate no-show from the menu', async ({ page }, info) => {
    const item = await scheduled(info, 'неявка кандидата', 'started');
    await start(page, item, planned);
    await shot(page, info, 'recruiter', 'no-show-dialog', item, async () => {
      await pickMenuItem(page, copy.interview.noShowCandidate);
      await expect(dialogOf(page)).toBeVisible();
    });

    await openCard(page, item, item.name);
    await pickMenuItem(page, copy.interview.noShowCandidate);
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.noShowCandidate).click();
    await expect(toast(page, copy.interview.noShowCandidate)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(button(page, copy.interview.pass)).toHaveCount(0);
    await expect(status(page)).toHaveText(copy.interview.noShowCandidate);
    await expect(page.getByText(copy.interview.needsNewTime)).toBeVisible();
    await shot(page, info, 'recruiter', 'interview-no-show', item);

    await openCard(page, item, item.name);
    await button(page, copy.interview.changeTime).click();
    const when = fieldIn(page, copy.schedule.scheduledAt);
    await expect(when).toHaveValue('');
    await when.fill('2030-01-20T15:00');
    await confirmIn(page, copy.interview.changeTime).click();
    await expect(toast(page, copy.interview.timeChanged)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();

    await backdate(item.applicationId);
    await openCard(page, item, item.name);
    await pickMenuItem(page, copy.interview.noShowCandidate);
    await confirmIn(page, copy.interview.noShowCandidate).click();
    await expect(page.getByText(copy.interview.secondNoShow)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'recruiter', 'interview-second-no-show', item);
    const propose = page
      .locator('[data-pipeline-status] p')
      .filter({ hasText: copy.interview.secondNoShow })
      .locator('..')
      .getByRole('button', { name: messages.candidates.close.reject });
    await openCard(page, item, item.name);
    await propose.click();
    await expect(dialogOf(page).getByRole('combobox')).toContainText(
      'Кандидат не виходить на звʼязок',
    );
  });

  test('changes the time and refuses a past one', async ({ page }, info) => {
    const item = await scheduled(info, 'зміна часу', 'future');
    await start(page, item, planned);
    await expect(
      page.getByRole('link', { name: copy.interview.join }),
    ).toHaveAttribute('href', MEET);
    const download = page.waitForEvent('download');
    await button(page, copy.interview.addToCalendar).click();
    expect((await download).suggestedFilename()).toBe('interview.ics');
    await shot(page, info, 'recruiter', 'interview-planned', item);
    await shot(page, info, 'recruiter', 'ready-message', item, async () => {
      await button(page, copy.message.title).click();
      await expect(page.getByText(copy.message.copy)).toBeVisible();
    });
    await shot(page, info, 'recruiter', 'change-time-past', item, async () => {
      await button(page, copy.interview.changeTime).click();
      await fieldIn(page, copy.schedule.scheduledAt).fill('2020-01-15T15:00');
      await expect(
        dialogOf(page).getByText(copy.error.timeInPast),
      ).toBeVisible();
    });

    await openCard(page, item, item.name);
    await button(page, copy.interview.changeTime).click();
    const confirm = confirmIn(page, copy.interview.changeTime);
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await fieldIn(page, copy.schedule.duration).fill('60');
    await checkAccessibility(page, info);
    await confirm.click();
    await expect(toast(page, copy.interview.timeChanged)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(button(page, copy.message.title).first()).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  test('changes the screening call', async ({ page }, info) => {
    const item = await seed(info, 'зміна скринінгу');
    await advance(RECRUITER, item.applicationId, 'IN_WORK');
    await start(page, item, copy.status.inWork);
    await shot(
      page,
      info,
      'recruiter',
      'change-screening-dialog',
      item,
      async () => {
        await pickMenuItem(page, copy.interview.changeScreening);
        await fieldIn(page, copy.start.meetUrl).fill('https://zoom.us/j/1');
        await fieldIn(page, copy.start.meetUrl).blur();
        await expect(
          dialogOf(page).getByText(copy.meet.invalid).first(),
        ).toBeVisible();
      },
    );

    await openCard(page, item, item.name);
    await pickMenuItem(page, copy.interview.changeScreening);
    const confirm = confirmIn(page, copy.interview.changeScreening);
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await fieldIn(page, copy.start.meetUrl).fill(
      'https://meet.google.com/xyz-abcd-efg',
    );
    await checkAccessibility(page, info);
    await confirm.click();
    await expect(dialogOf(page)).toBeHidden();
  });

  test('refuses a duration outside the range', async ({ page }, info) => {
    const item = await seed(info, 'тривалість співбесіди');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await acceptAsTeamLead(item.applicationId);
    await start(page, item, copy.status.accepted);
    await shot(
      page,
      info,
      'recruiter',
      'schedule-duration-error',
      item,
      async () => {
        await button(page, copy.actions.schedule).click();
        await fieldIn(page, copy.schedule.duration).fill('600');
        await expect(
          dialogOf(page).getByText(copy.schedule.durationInvalid),
        ).toBeVisible();
      },
    );
  });

  test('shows why «Passed» waits on a paused vacancy', async ({
    page,
  }, info) => {
    const vacancy = await addTeamFixture({
      title: 'Медіабаєр — пауза співбесіди',
      status: 'OPEN',
      teamLead: VASYL,
      recruiters: [RECRUITER],
    });
    vacancies.push(vacancy);
    const item = await scheduled(info, 'пауза', 'started', vacancy.id);
    await withOwner(
      (sql) => sql`
        update app.vacancy set status = 'ON_HOLD' where id = ${vacancy.id}`,
    );
    await start(page, item, planned);
    const pass = button(page, copy.interview.pass);
    await expect(pass).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(copy.error.onHold).first()).toBeAttached();
    await expect(button(page, copy.interview.notPass)).toBeVisible();
    await expect(page.getByRole('note')).toContainText(copy.error.onHold);
    await checkAccessibility(page, info);
    await shot(page, info, 'recruiter', 'interview-on-hold', item);
  });
});

test.describe('Team Lead on the card [PIPE-07, RESCH-01, RESCH-02]', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('records «Not passed» with a reason and can undo it', async ({
    page,
  }, info) => {
    const item = await scheduled(info, 'результат не пройдено', 'started');
    await start(page, item, planned);
    await shot(page, info, 'team-lead', 'interview-started', item);
    const prepare = async () => {
      await button(page, copy.interview.notPass).click();
      await expect(dialogOf(page).getByRole('combobox')).toContainText(
        'Співбесіду з тімлідом не пройдено',
      );
      await fieldIn(page, copy.interview.feedback).fill(FEEDBACK);
    };
    await shot(page, info, 'team-lead', 'not-pass-dialog', item, prepare);

    await openCard(page, item, item.name);
    await prepare();
    await expect(dialogOf(page).getByTestId('on-behalf-banner')).toHaveCount(0);
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.notPass).click();
    await expect(toast(page, copy.interview.failed)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
  });

  test('asks for another time, gets a counter and accepts it', async ({
    page,
  }, info) => {
    const item = await scheduled(info, 'перенесення', 'future');
    await start(page, item, planned);
    const slot = copy.slots.option.replace('{n}', '1');
    await shot(
      page,
      info,
      'team-lead',
      'request-time-dialog',
      item,
      async () => {
        await button(page, copy.interview.requestTime).click();
        await fieldIn(page, slot).fill('2020-01-14T11:00');
        await expect(
          dialogOf(page).getByText(copy.error.timeInPast),
        ).toBeVisible();
        await fieldIn(page, copy.decline.comment).fill('Маю планерку');
      },
    );

    await openCard(page, item, item.name);
    await button(page, copy.interview.requestTime).click();
    await fieldIn(page, slot).fill('2030-01-16T11:00');
    await fieldIn(page, copy.decline.comment).fill('Маю планерку');
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.requestTime).click();
    await expect(toast(page, copy.interview.requested)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(button(page, copy.interview.requestTime)).toHaveCount(0);

    await asUser(page, RECRUITER);
    await openCard(page, item, item.name);
    await expect(
      page.getByText(copy.interview.pendingReschedule),
    ).toBeVisible();
    await expect(page.getByText('Маю планерку')).toBeVisible();
    await shot(page, info, 'recruiter', 'request-pending', item);
    await shot(
      page,
      info,
      'recruiter',
      'confirm-time-dialog',
      item,
      async () => {
        await button(page, copy.interview.confirmTime).click();
        await dialogOf(page).getByRole('radio').first().click();
      },
    );
    await shot(
      page,
      info,
      'recruiter',
      'counter-time-dialog',
      item,
      async () => {
        await button(page, copy.interview.counterTime).click();
        await fieldIn(page, slot).fill('2030-01-17T11:00');
      },
    );
    await openCard(page, item, item.name);
    await button(page, copy.interview.counterTime).click();
    await fieldIn(page, slot).fill('2030-01-17T11:00');
    await fieldIn(page, copy.decline.comment).fill('Тімліду зручно пізніше');
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.counterTime).click();
    await expect(toast(page, copy.interview.countered)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();

    await asUser(page, VASYL);
    await openCard(page, item, item.name);
    await shot(
      page,
      info,
      'team-lead',
      'accept-counter-dialog',
      item,
      async () => {
        await button(page, copy.interview.confirmTime).click();
        await expect(dialogOf(page)).toBeVisible();
      },
    );
    await openCard(page, item, item.name);
    await button(page, copy.interview.confirmTime).click();
    await dialogOf(page).getByRole('radio').first().click();
    await checkAccessibility(page, info);
    await confirmIn(page, copy.interview.confirmTime).click();
    await expect(toast(page, copy.interview.timeChanged)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(page.getByText(copy.interview.pendingReschedule)).toHaveCount(
      0,
    );
  });
});
