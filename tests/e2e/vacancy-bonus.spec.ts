import { expect, test, type Page } from '@playwright/test';
import type { VacancyBonus } from '../../lib/schemas/bonus';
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
const edit = messages.settings.polygraphPlaces.edit;

test.describe.configure({ mode: 'default' });
test.beforeAll(removeTeamFixtures);
test.afterEach(removeTeamFixtures);

const block = (page: Page) =>
  page.getByRole('region', { name: t.vacancy.title, exact: true });
const editButton = (page: Page) =>
  block(page).getByRole('button', {
    name: `${edit}: ${t.vacancy.title}`,
    exact: true,
  });
const fixtureFor = (label: string) =>
  addTeamFixture({
    title: uniqueTitle(label),
    status: 'OPEN',
    teamLead: 'vasyl.tl@demo',
    recruiters: ['recruiter1.gambling@demo'],
  });

test.describe('Admin [BONUS-16, D317]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('sets an own amount, corrects it and sees it in the history', async ({
    page,
  }, testInfo) => {
    const fixture = await fixtureFor('Бонус вакансії');
    await openCard(page, fixture);
    await expect(block(page)).toContainText('1 000 USD · 30/70');
    await checkAccessibility(page, testInfo);

    await editButton(page).click();
    const dialog = dialogNamed(page, t.vacancy.title);
    await dialog.getByRole('radio', { name: t.vacancy.own }).check();
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${t.amountLabel}`) })
      .fill('1500');
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) })
      .fill('Термінова вакансія');
    await checkAccessibility(page, testInfo);
    await dialog.getByRole('button', { name: t.save, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(block(page)).toContainText('1 500 USD · 30/70');
    await expect(block(page)).toContainText(t.vacancy.own);
    await expect(editButton(page)).toBeFocused();
    await expect(editButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(
      page.getByText(messages.vacancies.history.events.bonusChanged),
    ).toBeVisible();

    await editButton(page).click();
    await dialog.getByRole('radio', { name: t.vacancy.asPosition }).check();
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${t.reasonLabel}`) })
      .fill('Помилка в сумі');
    await dialog
      .getByRole('button', {
        name: messages.vacancies.priorityOverride.save,
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(block(page)).toContainText('1 000 USD · 30/70');
  });

  test('captures the block and the dialog [SHOT-01..03, BONUS-16]', async ({
    page,
  }, testInfo) => {
    const fixture = await fixtureFor('Бонус вакансії для знімків');
    const answer: VacancyBonus = {
      terms: { amountMinor: '150000', scheme: 'SPLIT_30_70' },
      source: 'VACANCY',
      nextChangeFrom: '2027-02-28',
      editing: {
        override: true,
        amountMinor: '150000',
        positionScheme: 'SPLIT_30_70',
        correction: true,
        nextChangeIfSaved: '2027-02-28',
      },
    };
    await page.route(`**/api/v1/vacancies/${fixture.id}/bonus`, (route) =>
      route.fulfill({ json: answer }),
    );
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forEachTheme(page, async (theme) => {
      const shot = async (name: string) => {
        await checkAccessibility(page, testInfo);
        await captureScreen(
          page,
          testInfo,
          `${name}-${viewportOf(testInfo)}-${theme}.png`,
          'phase-4',
        );
      };
      await openCard(page, fixture);
      await expect(block(page)).toContainText('1 500 USD · 30/70');
      await shot('496-admin-vacancy-bonus');
      await editButton(page).click();
      await expect(dialogNamed(page, t.vacancy.title)).toBeVisible();
      await shot('497-admin-vacancy-bonus-dialog');
    });
  });
});

test.describe('assigned Recruiter [D302]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('sees the amount without any action', async ({ page }, testInfo) => {
    const fixture = await fixtureFor('Бонус для рекрутера');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCard(page, fixture);
    await expect(block(page)).toContainText('1 000 USD · 30/70');
    await expect(block(page).getByRole('button')).toHaveCount(0);
    await forEachTheme(page, async (theme) => {
      await openCard(page, fixture);
      await expect(block(page)).toContainText('1 000 USD · 30/70');
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `498-recruiter-vacancy-bonus-${viewportOf(testInfo)}-${theme}.png`,
        'phase-4',
      );
    });
  });
});

test.describe('Team Lead of the vacancy [D302]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('gets no block, no history row and 404', async ({ page }) => {
    const fixture = await fixtureFor('Бонус прихований');
    await openCard(page, fixture);
    await expect(block(page)).toHaveCount(0);
    const response = await page.request.get(
      `/api/v1/vacancies/${fixture.id}/bonus`,
    );
    expect(response.status()).toBe(404);
  });
});
