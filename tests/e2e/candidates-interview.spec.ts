import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import {
  acceptAsTeamLead,
  advance,
  bumpVersion,
  button,
  candidateName,
  capture,
  cleanup,
  copy,
  dialogOf,
  MEET,
  openCard,
  scheduleInterview,
  seedApplication,
  status,
  toast,
  type Seeded,
} from './support/pipeline';
import { freezeGalleryClock } from './support/vacancy-gallery';

const HEAD = 'head.recruiter.gambling@demo';
const RECRUITER = 'recruiter1.gambling@demo';
const AT = '2030-01-15T15:00';
const PLANNED = copy.status.interviewAt.replace('{at}', '15.01, 15:00');

let seeded: Seeded | null = null;
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  await cleanup(seeded);
  seeded = null;
});

async function accepted(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  seeded = await seedApplication(RECRUITER, name);
  await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
  await acceptAsTeamLead(seeded.applicationId);
  return { ...seeded, name };
}

async function fill(page: Page) {
  const dialog = dialogOf(page);
  await dialog.getByLabel(new RegExp(`^${copy.schedule.scheduledAt}`)).fill(AT);
  await dialog.getByLabel(new RegExp(`^${copy.start.meetUrl}`)).fill(MEET);
}

const shot = (
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  item: Seeded,
  prepare?: Parameters<typeof capture>[5],
) => capture(page, info, role, state, item, prepare, undefined, '321');

test.describe('recruiter owner schedules the Team Lead interview [PIPE-08, RESCH-01]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('from the accepted card to the planned time', async ({ page }, info) => {
    const item = await accepted(info, 'співбесіда');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, item, item.name);
    await expect(status(page)).toContainText(copy.status.accepted);
    const open = button(page, copy.actions.schedule);
    await expect(open).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'recruiter', 'interview-accepted', item);

    await open.click();
    const dialog = dialogOf(page);
    const when = dialog.getByLabel(new RegExp(`^${copy.schedule.scheduledAt}`));
    const confirm = dialog.getByRole('button', { name: copy.schedule.title });
    await expect(when).toBeFocused();
    await expect(
      dialog.getByLabel(new RegExp(`^${copy.schedule.teamLead}`)),
    ).toHaveValue('Василь Мороз');
    await expect(
      dialog.getByLabel(new RegExp(`^${copy.schedule.duration}`)),
    ).toHaveValue('45');
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await when.fill('2020-01-15T15:00');
    await expect(dialog.getByText(copy.error.timeInPast).first()).toBeVisible();
    await fill(page);
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await dialog.getByRole('button', { name: messages.common.cancel }).click();
    await expect(open).toBeFocused();
    await shot(page, info, 'recruiter', 'schedule-dialog', item, async () => {
      await button(page, copy.actions.schedule).click();
      await fill(page);
    });

    await openCard(page, item, item.name);
    await button(page, copy.actions.schedule).click();
    await fill(page);
    await dialogOf(page)
      .getByRole('button', { name: copy.schedule.title })
      .click();
    await expect(toast(page, PLANNED)).toBeVisible();
    await expect(dialogOf(page)).toBeHidden();
    await expect(status(page)).toHaveText(PLANNED);
    await expect(page.locator('[data-pipeline-status]')).toBeFocused();
    await expect(button(page, copy.actions.schedule)).toHaveCount(0);
    await checkAccessibility(page, info);
    await shot(page, info, 'recruiter', 'interview-scheduled', item);
  });

  test('closes with one button when the application changed', async ({
    page,
  }, info) => {
    const item = await accepted(info, 'гонка співбесіди');
    await openCard(page, item, item.name);
    await button(page, copy.actions.schedule).click();
    await fill(page);
    await bumpVersion(RECRUITER, item.applicationId);
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: copy.schedule.title }).click();
    await expect(dialog.getByRole('alert')).toContainText(copy.error.stale);
    await expect(
      dialog.getByRole('button', { name: messages.common.cancel }),
    ).toHaveCount(0);
    await checkAccessibility(page, info);
    await dialog.getByRole('button', { name: messages.common.close }).click();
    await expect(dialog).toBeHidden();
  });
});

test.describe('Team Lead sees the planned time only [PIPE-08]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('reads the line without a schedule button', async ({ page }, info) => {
    const item = await accepted(info, 'співбесіда тімліда');
    await scheduleInterview(HEAD, item.applicationId, '2030-01-15T13:00:00Z');
    await freezeGalleryClock(page, { wallClock: true });
    await openCard(page, item, item.name);
    await expect(status(page)).toHaveText(PLANNED);
    await expect(button(page, copy.actions.schedule)).toHaveCount(0);
    await checkAccessibility(page, info);
    await shot(page, info, 'team-lead', 'interview-scheduled', item);
  });
});
