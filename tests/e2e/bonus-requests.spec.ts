import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { addTeamFixture, removeTeamFixtures } from '../support/vacancy-team-db';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import { dialogNamed, openCard, uniqueTitle } from './support/vacancy-team';

const t = messages.bonus;
const r = messages.bonus.request;

test.describe.configure({ mode: 'serial' });
test.beforeAll(removeTeamFixtures);
test.afterAll(removeTeamFixtures);

const block = (page: Page) =>
  page.getByRole('region', { name: t.vacancy.title, exact: true });
const queue = (page: Page) =>
  page.getByRole('region', { name: r.title, exact: true });
const actionOn = (page: Page, action: string, name: string) =>
  page.getByRole('button', { name: `${action}: ${name}`, exact: true });

test('Head proposes, withdraws, proposes again and Admin approves [BONUS-17, D302]', async ({
  browser,
}, testInfo) => {
  const fixture = await addTeamFixture({
    title: uniqueTitle('Запит на бонус'),
    status: 'OPEN',
    teamLead: 'vasyl.tl@demo',
    recruiters: ['recruiter1.gambling@demo'],
  });
  const headContext = await browser.newContext({
    storageState: sessionFile('head.recruiter.gambling@demo'),
  });
  const adminContext = await browser.newContext({
    storageState: sessionFile('admin@demo'),
  });
  const head = await headContext.newPage();
  const admin = await adminContext.newPage();
  for (const page of [head, admin]) {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }

  const propose = async () => {
    await actionOn(head, r.propose, t.vacancy.title).click();
    const dialog = dialogNamed(head, t.vacancy.title);
    await dialog.getByRole('radio', { name: t.vacancy.own }).check();
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${t.amountLabel}`) })
      .fill('1500');
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) })
      .fill('Термінова вакансія');
    await checkAccessibility(head, testInfo);
    await dialog.getByRole('button', { name: r.propose, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(block(head)).toContainText(r.status.PENDING);
  };

  await openCard(head, fixture);
  await propose();
  await expect(block(head)).toContainText('1 000 USD · 30/70');
  await actionOn(head, r.withdraw, t.vacancy.title).click();
  await head
    .getByRole('alertdialog')
    .getByRole('button', { name: r.withdraw, exact: true })
    .click();
  await expect(head.getByRole('alertdialog')).toHaveCount(0);
  await expect(block(head)).not.toContainText(r.status.PENDING);
  await propose();

  const shot = async (page: Page, name: string, theme: string) => {
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      `${name}-${viewportOf(testInfo)}-${theme}.png`,
      'phase-4',
    );
  };
  await forEachTheme(head, async (theme) => {
    await openCard(head, fixture);
    await expect(block(head)).toContainText(r.status.PENDING);
    await shot(head, '499-head-vacancy-bonus-pending', theme);
    await head.goto('/settings/bonuses');
    await expect(queue(head)).toContainText(fixture.title);
    await shot(head, '500-head-bonus-requests', theme);
  });
  await forEachTheme(admin, async (theme) => {
    await admin.goto('/settings/bonuses');
    await expect(queue(admin)).toContainText(fixture.title);
    await shot(admin, '501-admin-bonus-requests', theme);
    await actionOn(admin, r.decline, fixture.title).click();
    await expect(admin.getByRole('alertdialog')).toBeVisible();
    await shot(admin, '502-admin-bonus-decline', theme);
    await admin.keyboard.press('Escape');
    await expect(actionOn(admin, r.decline, fixture.title)).toBeFocused();
  });

  await admin.goto('/home');
  await expect(
    admin.getByText(messages.dashboard.tasks.kind.BONUS_REQUEST).first(),
  ).toBeVisible();
  await admin.goto('/settings/bonuses');
  await actionOn(admin, r.approve, fixture.title).click();
  await admin
    .getByRole('alertdialog')
    .getByRole('button', { name: r.approve, exact: true })
    .click();
  await expect(admin.getByRole('alertdialog')).toHaveCount(0);
  await expect(actionOn(admin, r.approve, fixture.title)).toHaveCount(0);

  await head.goto('/settings/bonuses');
  await expect(queue(head)).toContainText(r.status.APPROVED);
  await openCard(head, fixture);
  await expect(block(head)).toContainText('1 500 USD · 30/70');

  await headContext.close();
  await adminContext.close();
});
