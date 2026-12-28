import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  cleanupProbation,
  placeOnProbation,
  probationPanel,
} from './support/probation';
import {
  advance,
  button,
  candidateName,
  openCard,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const OWNER = 'recruiter1.gambling@demo';
const copy = messages.applications.probation;
const tasks = messages.dashboard.tasks;
const seeded: Seeded[] = [];

test.beforeEach(() => {
  test.setTimeout(180_000);
});
test.afterEach(async () => {
  const failures: unknown[] = [];
  for (const item of seeded.splice(0))
    await cleanupProbation(item).catch((error: unknown) =>
      failures.push(error),
    );
  expect(failures).toEqual([]);
});

async function onProbation(info: TestInfo, label: string, daysAgo: number) {
  const name = candidateName(info, label);
  const item = await seedApplication(OWNER, name);
  seeded.push(item);
  await advance(OWNER, item.applicationId, 'SUBMITTED_TO_TL');
  await placeOnProbation(item.applicationId, { daysAgo });
  return { ...item, name };
}

const status = (page: Page) => probationPanel(page).getByRole('status').first();
const action = (page: Page, name: string) =>
  probationPanel(page).getByRole('button', { name, exact: true });
const dialogNamed = (page: Page, name: string) =>
  page.getByRole('dialog', { name, exact: true });
const dayOf = (day: number) =>
  messages.candidates.card.probation
    .replace('{day}', String(day))
    .replace('{length}', '90');

async function confirm(page: Page, title: string) {
  const dialog = dialogNamed(page, title);
  await dialog.getByRole('button', { name: title, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe('Team Lead', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('passes the probation early on day 31 [PROB-03]', async ({
    page,
  }, info) => {
    const item = await onProbation(info, 'пройдено тімлідом', 30);
    await openCard(page, item, item.name);
    await expect(status(page)).toHaveText(dayOf(31));

    await action(page, copy.actions.passEarly).click();
    await expect(dialogNamed(page, copy.actions.passEarly)).toContainText(
      copy.passConsequence,
    );
    await confirm(page, copy.actions.passEarly);

    await expect(status(page)).toHaveText(copy.states.passedEarly);
    await expect(probationPanel(page).getByRole('button')).toHaveCount(0);
  });

  test('sees the ending and the overdue probation in the tasks [PROB-06, UI-01]', async ({
    page,
  }, info) => {
    const ending = await onProbation(info, 'задача закінчення', 84);
    const overdue = await onProbation(info, 'задача прострочення', 95);
    await openHydrated(page, '/home');
    const row = (kind: string, name: string) =>
      page.getByRole('link').filter({ hasText: kind }).filter({
        hasText: name,
      });
    const reveal = async (kind: string, name: string) => {
      const found = row(kind, name);
      await expect(async () => {
        if (!(await found.isVisible()))
          await button(page, tasks.showMore).click({ timeout: 1_000 });
        await expect(found).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      return found;
    };
    await expect(
      await reveal(tasks.kind.PROBATION_ENDING, ending.name),
    ).toContainText(tasks.probationDaysLeft.replace('{n}', '5'));

    const late = await reveal(tasks.kind.PROBATION_OVERDUE, overdue.name);
    await late.click();
    await expect(page).toHaveURL(new RegExp(`\\?app=${overdue.applicationId}`));
    await expect(status(page)).toHaveText(copy.overdue);
    await expect(action(page, copy.actions.pass)).toBeVisible();
  });
});

test.describe('Head HR', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('records a failed probation with a reason [PROB-04]', async ({
    page,
  }, info) => {
    const reason = 'Порушення дисципліни';
    const item = await onProbation(info, 'не пройдено', 10);
    await openCard(page, item, item.name);

    await action(page, copy.actions.fail).click();
    await dialogNamed(page, copy.actions.fail)
      .getByRole('radio', { name: reason })
      .click();
    await confirm(page, copy.actions.fail);

    await expect(status(page)).toHaveText(copy.states.failed);
    await expect(probationPanel(page)).toContainText(reason);
  });
});

test.describe('Admin', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('corrects the start to an earlier date and undoes a pass [PROB-05]', async ({
    page,
  }, info) => {
    const item = await onProbation(info, 'виправлення дати', 40);
    await openCard(page, item, item.name);
    await expect(status(page)).toHaveText(dayOf(41));

    await action(page, copy.actions.correct).click();
    const correction = dialogNamed(page, copy.actions.correct);
    const date = correction.getByLabel(copy.fields.start);
    const earlier = await date.getAttribute('max');
    const value = new Date(`${earlier}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() - 4);
    await date.fill(value.toISOString().slice(0, 10));
    await correction.getByRole('textbox').last().fill('Вийшов раніше');
    await confirm(page, copy.actions.correct);
    await expect(status(page)).toHaveText(dayOf(46));

    await action(page, copy.actions.passEarly).click();
    await confirm(page, copy.actions.passEarly);
    await expect(status(page)).toHaveText(copy.states.passedEarly);

    await action(page, copy.actions.undo).click();
    await dialogNamed(page, copy.actions.undo)
      .getByRole('textbox')
      .fill('Помилково завершено');
    await confirm(page, copy.actions.undo);
    await expect(status(page)).toHaveText(dayOf(46));
  });
});
