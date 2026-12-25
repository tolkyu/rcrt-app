import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { addTeamFixture, removeTeamFixtures } from '../support/vacancy-team-db';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import {
  detailOf,
  dialogNamed,
  openCard,
  toastWith,
  uniqueTitle,
} from './support/vacancy-team';

const t = messages.vacancies.priorityOverride;

test.use({ storageState: sessionFile('admin@demo') });
test.beforeAll(removeTeamFixtures);
test.afterEach(removeTeamFixtures);

const section = (page: Page) =>
  page.getByRole('region', { name: t.title, exact: true });
const change = (page: Page) =>
  section(page).getByRole('button', { name: t.change, exact: true });

test('Admin sets 0 for one vacancy, sees it after a reload and clears it [ROUTE-01]', async ({
  page,
}, testInfo) => {
  const fixture = await addTeamFixture({
    title: uniqueTitle('Пріоритет вакансії'),
    status: 'OPEN',
    teamLead: 'vasyl.tl@demo',
    recruiters: ['recruiter1.gambling@demo'],
  });
  await installFixedClock(page);
  await openCard(page, fixture);
  await expect(section(page).getByText(t.inherited)).toBeVisible();

  await change(page).click();
  const dialog = dialogNamed(page, t.title);
  await dialog.getByLabel(t.field).fill('100');
  await dialog.getByRole('button', { name: t.save }).click();
  await expect(dialog.getByText(t.invalid)).toBeVisible();
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    await openCard(page, fixture);
    await change(page).click();
    await dialog.getByLabel(t.field).fill('100');
    await dialog.getByRole('button', { name: t.save }).click();
    await expect(dialog.getByText(t.invalid)).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `348-admin-vacancy-priority-dialog-invalid-${viewport}-${theme}.png`,
      'phase-3',
    );
  });

  await dialog.getByLabel(t.field).fill('0');
  await dialog.getByRole('button', { name: t.save }).click();
  await expect(toastWith(page, t.toast.saved)).toBeVisible();
  await expect(section(page).getByText(t.overridden)).toBeVisible();
  expect((await detailOf(page.request, fixture.id)).teamLeadPriority).toEqual(
    expect.objectContaining({ override: 0 }),
  );
  await forEachTheme(page, async (theme) => {
    await openCard(page, fixture);
    await expect(section(page).getByText(t.overridden)).toBeVisible();
    await captureScreen(
      page,
      testInfo,
      `347-admin-vacancy-priority-overridden-${viewport}-${theme}.png`,
      'phase-3',
    );
  });
  await expect(
    page.getByText(
      messages.vacancies.history.events.priorityOverrideChanged
        .replace('{from}', t.historyInherited)
        .replace('{to}', 'П0'),
    ),
  ).toBeVisible();

  await change(page).click();
  await dialog.getByLabel(t.field).fill('');
  await dialog.getByRole('button', { name: t.save }).click();
  await expect(section(page).getByText(t.inherited)).toBeVisible();
});

test('a vacancy without a Team Lead keeps the control with its reason [ROUTE-01]', async ({
  page,
}, testInfo) => {
  const fixture = await addTeamFixture({
    title: uniqueTitle('Без тімліда'),
    status: 'OPEN',
    teamLead: null,
    recruiters: ['recruiter1.gambling@demo'],
  });
  await installFixedClock(page);
  await openCard(page, fixture);
  await expect(change(page)).toHaveAttribute('aria-disabled', 'true');
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    await openCard(page, fixture);
    await change(page).focus();
    await expect(page.getByText(t.noTeamLead).first()).toBeAttached();
    await captureScreen(
      page,
      testInfo,
      `349-admin-vacancy-priority-blocked-${viewport}-${theme}.png`,
      'phase-3',
      { keepFocus: true },
    );
  });
});

test('a closed vacancy keeps the control with its reason [ROUTE-01]', async ({
  page,
}, testInfo) => {
  const fixture = await addTeamFixture({
    title: uniqueTitle('Закрита вакансія'),
    status: 'FILLED',
    teamLead: 'vasyl.tl@demo',
    recruiters: ['recruiter1.gambling@demo'],
  });
  await installFixedClock(page);
  await openCard(page, fixture);
  await expect(change(page)).toHaveAttribute('aria-disabled', 'true');
  const viewport = viewportOf(testInfo);
  await forEachTheme(page, async (theme) => {
    await openCard(page, fixture);
    await change(page).focus();
    await expect(page.getByText(t.closed).first()).toBeAttached();
    await captureScreen(
      page,
      testInfo,
      `351-admin-vacancy-priority-closed-${viewport}-${theme}.png`,
      'phase-3',
      { keepFocus: true },
    );
  });
});
