import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoCandidateId } from '../../server/db/seed/candidates';
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  installFixedClock,
  viewportOf,
  expectNoWallClock,
  freezeWallClockValues,
  expectCvSettled,
} from './screens';
import {
  collapsedActionTarget,
  moreActions,
  openCollapsedAction,
} from './support/card-actions';
import { freezeGalleryClock } from './support/vacancy-gallery';

const t = messages.candidates.delete;
const action = messages.candidates.actions.delete;
const HEAD = 'head.recruiter.gambling@demo';
const IHOR = demoCandidateId('ihor-bondarenko');
const IHOR_NAME = 'Ігор Бондаренко';
const LONG_NAME =
  'Олександра-Вікторія Константинопольська-Різдвяно-Задунайська Довгопрізвищенкоперебийніспідкаблуцька';

const shot = async (
  page: Page,
  info: TestInfo,
  state: string,
  theme: string,
) => {
  await expectNoWallClock(page);
  await expectCvSettled(page);
  await captureScreen(
    page,
    info,
    `98-head-recruiter-candidate-${state}-${viewportOf(info)}-${theme}.png`,
    'phase-2',
  );
};

const trigger = (page: Page) => collapsedActionTarget(page, action);
const dialogOf = (page: Page) => page.getByRole('alertdialog');

async function darkTheme(page: Page) {
  await page
    .context()
    .addCookies([
      { name: 'theme', value: 'dark', url: new URL(page.url()).origin },
    ]);
}

async function openDialog(page: Page) {
  await openCollapsedAction(page, action);
  await expect(
    dialogOf(page).getByRole('heading', { name: t.title }),
  ).toBeVisible();
}

test.describe('delete a candidate: head recruiter [STORY-CAND-DEL-1, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  let created: string | undefined;

  test.afterEach(async ({ page }) => {
    if (!created) return;
    await page.request.post(`/api/v1/candidates/${created}/delete`, {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: { expectedVersion: 1, reason: 'Прибирання після тесту' },
    });
    created = undefined;
  });

  test('asks for a reason, returns focus on cancel and explains an active application', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(trigger(page)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-action', 'light');

    await openDialog(page);
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: t.confirm });
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-dialog', 'light');
    await dialog.getByRole('button', { name: t.keep }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger(page)).toBeFocused();

    await openDialog(page);
    await dialog.getByRole('textbox').fill('Дубль запису з імпорту');
    await confirm.click();
    await expect(dialog.getByText(t.error.blocked)).toBeVisible();
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-blocked', 'light');

    await darkTheme(page);
    await openHydrated(page, `/candidates/${IHOR}`);
    await openDialog(page);
    await shot(page, info, 'delete-dialog', 'dark');
  });

  test('shows the armed confirm, the pending request and a lost connection', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    let drop: () => Promise<void> = () => Promise.resolve();
    await freezeGalleryClock(page, { wallClock: true });
    await page.route(`**/api/v1/candidates/${IHOR}/delete`, (route) => {
      drop = () => route.abort('failed');
    });
    await openHydrated(page, `/candidates/${IHOR}`);
    await openDialog(page);
    const dialog = dialogOf(page);
    const confirm = dialog.getByRole('button', { name: t.confirm });
    await dialog.getByRole('textbox').fill('Дубль запису з імпорту');
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await shot(page, info, 'delete-ready', 'light');

    await confirm.click();
    await expect(confirm).toHaveAttribute('aria-busy', 'true');
    await shot(page, info, 'delete-pending', 'light');

    await drop();
    await expect(dialog.getByText(t.error.network)).toBeVisible();
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    await checkAccessibility(page, info);
    await shot(page, info, 'delete-network', 'light');
  });

  test('keeps the header and the dialog usable with a very long name', async ({
    page,
  }, info) => {
    await installFixedClock(page, [[IHOR_NAME, LONG_NAME]], {
      wallClock: true,
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(`**/api/v1/candidates/${IHOR}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: freezeWallClockValues(await response.text()).replaceAll(
          IHOR_NAME,
          LONG_NAME,
        ),
      });
    });
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(
      page.getByRole('heading', { level: 1, name: LONG_NAME }),
    ).toBeVisible();
    if (viewportOf(info) === 'mobile')
      expect(
        (await page
          .getByRole('heading', { level: 1, name: LONG_NAME })
          .boundingBox())!.width,
      ).toBeGreaterThan(300);
    await shot(page, info, 'delete-long-name-card', 'light');
    await openDialog(page);
    await shot(page, info, 'delete-long-name-dialog', 'light');
  });

  test('deletes a record, keeps the list filters and never shows it again on Back', async ({
    page,
  }) => {
    const verticals = (await (
      await page.request.get('/api/v1/verticals')
    ).json()) as { items: { id: string; name: string }[] };
    const name = `Видалення ${randomUUID().slice(0, 8)}`;
    const response = await page.request.post('/api/v1/candidates', {
      headers: { ...MUTATION_HEADERS, 'idempotency-key': randomUUID() },
      data: {
        verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!
          .id,
        fullName: name,
        sourceChannel: 'DJINNI',
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    const { id } = (await response.json()) as { id: string };
    created = id;

    await openHydrated(page, `/candidates/${id}?source=DJINNI`);
    await page
      .getByRole('link', { name: messages.candidates.card.back })
      .click();
    await page.getByRole('link', { name }).first().click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await openDialog(page);
    const dialog = dialogOf(page);
    await dialog.getByRole('textbox').fill('Помилковий запис');
    await dialog.getByRole('button', { name: t.confirm }).click();
    await expect(page).toHaveURL(/\/candidates\?source=DJINNI$/);
    await expect(page.getByText(t.done)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/candidates\?source=DJINNI$/);
    await expect(page.getByRole('link', { name })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/candidates/${id}\\?`));
    await expect(page.getByText(messages.errors.notFoundTitle)).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    expect(await page.title()).not.toContain(name);

    const gone = await page.goto(`/candidates/${id}`);
    expect(gone?.status()).toBe(404);
    expect(await page.content()).not.toContain(name);
  });
});

test.describe('delete a candidate: recruiter [STORY-CAND-DEL-1]', () => {
  test.use({ storageState: sessionFile('recruiter1.gambling@demo') });

  test('gets no delete action on an own candidate', async ({ page }) => {
    await openHydrated(page, `/candidates/${IHOR}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(
      page.getByRole('button', { name: action, exact: true }),
    ).toHaveCount(0);
    await moreActions(page).click();
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: action, exact: true }),
    ).toHaveCount(0);
  });
});
