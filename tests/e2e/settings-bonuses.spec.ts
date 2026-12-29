import { expect, test, type Page } from '@playwright/test';
import type { BonusChange, BonusPositionList } from '../../lib/schemas/bonus';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { toastWith, topmostAt } from '../support/toast';
import { captureScreen, forEachTheme, viewportOf } from './screens';

test.describe.configure({ mode: 'default' });

const t = messages.bonus;
const edit = messages.settings.polygraphPlaces.edit;
const PAGE = '/settings/bonuses';
const API = '/api/v1/bonus';
const DESIGNER = 'Крео-дизайнер';
const SEEDED = 'Медіабаєр — Facebook';
const CRYPTO_SEEDED = 'Крипто-трейдер';

const dialog = (page: Page) => page.getByRole('dialog');
const field = (page: Page, label: string) =>
  dialog(page).getByRole('textbox', { name: new RegExp(`^${label}`) });
const editButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `${edit}: ${name}`, exact: true });
const row = (page: Page, name: string) =>
  page
    .getByRole('row')
    .or(page.getByRole('listitem'))
    .filter({ hasText: name })
    .filter({ visible: true })
    .and(page.locator(':not([data-focus-key^="request:"])'));
const save = (page: Page) =>
  dialog(page).getByRole('button', { name: t.save, exact: true });

async function stored(page: Page, name: string) {
  const response = await page.request.get(`${API}/positions`);
  expect(response.status()).toBe(200);
  const { items } = (await response.json()) as BonusPositionList;
  return items.find((item) => item.name === name)!;
}

async function removeBonus(page: Page, name: string) {
  const current = await stored(page, name);
  if (current.amountMinor === null) return;
  const response = await page.request.post(`${API}/changes`, {
    headers: { ...MUTATION_HEADERS, 'Idempotency-Key': crypto.randomUUID() },
    data: {
      target: { type: 'POSITION', id: current.id },
      mode: 'REMOVE',
      reason: 'Відновлення демо-даних',
      expected: {
        override: false,
        amountMinor: current.amountMinor,
        scheme: current.scheme,
      },
    },
  });
  expect(response.status(), await response.text()).toBe(201);
}

test.describe('Admin [BONUS-01, BONUS-18, D303]', () => {
  test.use({ storageState: sessionFile('admin@demo') });
  test.beforeEach(({ page }) => removeBonus(page, DESIGNER));
  test.afterEach(({ page }) => removeBonus(page, DESIGNER));

  test('sets, changes and removes the bonus of a position', async ({
    page,
  }, testInfo) => {
    await openHydrated(page, PAGE);
    await expect(
      page
        .getByRole('navigation', { name: messages.settings.nav.label })
        .getByRole('link', { name: t.title, exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(row(page, DESIGNER)).toContainText(t.none);
    await checkAccessibility(page, testInfo);

    await editButton(page, DESIGNER).click();
    await expect(
      dialog(page).getByRole('radio', { checked: true }),
    ).toHaveCount(0);
    await save(page).click();
    await expect(dialog(page)).toContainText(t.errors.amount);
    await expect(dialog(page)).toContainText(t.errors.scheme);
    await expect(field(page, t.amountLabel)).toBeFocused();
    await checkAccessibility(page, testInfo);

    await field(page, t.amountLabel).fill('1000');
    await dialog(page)
      .getByRole('radio', { name: t.scheme.SPLIT_30_70 })
      .check();
    await field(page, t.reasonLabel).fill('Перша сума');
    await save(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, DESIGNER)).toContainText('1 000 USD · 30/70');
    await expect(editButton(page, DESIGNER)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(save(page)).toBeDisabled();
    await field(page, t.amountLabel).fill('2000');
    await dialog(page).getByRole('radio', { name: t.scheme.FULL }).check();
    await field(page, t.reasonLabel).fill('Нова сума');
    await save(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, DESIGNER)).toContainText('2 000 USD · 100%');

    await editButton(page, DESIGNER).click();
    await field(page, t.reasonLabel).fill('Більше не платимо');
    const remove = dialog(page).getByRole('button', {
      name: t.remove,
      exact: true,
    });
    await expect(toastWith(page, t.saved).first()).toBeAttached();
    await expect(
      toastWith(page, t.saved).filter({ visible: true }),
    ).toHaveCount(0);
    await remove.scrollIntoViewIfNeeded();
    await expect.poll(() => topmostAt(remove)).toBe(true);
    await remove.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row(page, DESIGNER)).toContainText(t.none);
    expect((await stored(page, DESIGNER)).amountMinor).toBeNull();
  });

  test('captures the list and the dialog [SHOT-01..03, BONUS-01]', async ({
    page,
  }, testInfo) => {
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
      await openHydrated(page, PAGE);
      await expect(row(page, DESIGNER)).toContainText(t.none);
      await shot('492-admin-bonuses');
      await editButton(page, DESIGNER).click();
      await expect(field(page, t.amountLabel)).toBeVisible();
      await shot('493-admin-bonuses-dialog');
      await save(page).click();
      await expect(dialog(page)).toContainText(t.errors.scheme);
      await shot('494-admin-bonuses-dialog-errors');
    });
  });
});

test.describe('Head Recruiter reads the own vertical [D302]', () => {
  test.use({ storageState: sessionFile('head.recruiter.gambling@demo') });

  test('sees amounts without any action', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openHydrated(page, PAGE);
    await expect(row(page, SEEDED)).toContainText('1 000 USD · 30/70');
    await expect(page.getByText(CRYPTO_SEEDED)).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: new RegExp(`^${edit}:`) }),
    ).toHaveCount(0);

    const current = await stored(page, SEEDED);
    const filed = await page.request.post(`${API}/changes`, {
      headers: { ...MUTATION_HEADERS, 'Idempotency-Key': crypto.randomUUID() },
      data: {
        target: { type: 'POSITION', id: current.id },
        mode: 'REMOVE',
        reason: 'Спроба',
        expected: {
          override: false,
          amountMinor: current.amountMinor,
          scheme: current.scheme,
        },
      },
    });
    expect(filed.status(), await filed.text()).toBe(201);
    const request = (await filed.json()) as BonusChange;
    const withdrawn = await page.request.post(
      `${API}/changes/${request.id}/withdraw`,
      { headers: MUTATION_HEADERS, data: {} },
    );
    expect(request.status).toBe('PENDING');
    expect(withdrawn.status(), await withdrawn.text()).toBe(200);
    expect((await stored(page, SEEDED)).amountMinor).toBe(current.amountMinor);

    await forEachTheme(page, async (theme) => {
      await openHydrated(page, PAGE);
      await expect(row(page, SEEDED)).toBeVisible();
      await checkAccessibility(page, testInfo);
      await captureScreen(
        page,
        testInfo,
        `495-head-recruiter-bonuses-${viewportOf(testInfo)}-${theme}.png`,
        'phase-4',
      );
    });
  });
});

for (const user of [
  'recruiter1.gambling@demo',
  'vasyl.tl@demo',
  'hr@demo',
  'head.hr@demo',
  'finance@demo',
] as const) {
  test.describe(`${user} has no «Бонуси»`, () => {
    test.use({ storageState: sessionFile(user) });

    test('gets the not-found page', async ({ page }) => {
      const response = await page.goto(PAGE);
      expect(response?.status()).toBe(404);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: messages.errors.notFoundTitle,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: messages.nav.settings }),
      ).toHaveCount(0);
    });
  });
}
