import { expect, test, type Page } from '@playwright/test';
import type {
  BonusChange,
  BonusLaunch,
  BonusPositionList,
} from '../../lib/schemas/bonus';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { toastWith, topmostAt } from '../support/toast';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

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

test.describe('Admin launches bonuses once [BONUS-21]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  const preview: BonusLaunch = {
    launched: false,
    applicationCount: 3,
    positions: [
      {
        positionId: '00000000-0000-4000-8000-000000000501',
        positionName: SEEDED,
        applicationCount: 2,
        hasAmount: true,
      },
      {
        positionId: '00000000-0000-4000-8000-000000000502',
        positionName: DESIGNER,
        applicationCount: 1,
        hasAmount: false,
      },
    ],
  };
  const launchDialog = (page: Page) => page.getByRole('alertdialog');
  const launchButton = (page: Page) =>
    page.getByRole('button', { name: t.launch.button, exact: true });

  test('loads the preview, captures missing amounts and retires a concurrent launch [SHOT-01..03]', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let releasePreview!: () => void;
    const previewReady = new Promise<void>((resolve) => {
      releasePreview = resolve;
    });
    let releaseLaunch!: () => void;
    const launchReady = new Promise<void>((resolve) => {
      releaseLaunch = resolve;
    });
    let reads = 0;
    let writes = 0;
    let launched = false;
    await page.route(`${API}/launch`, async (route) => {
      if (route.request().method() === 'GET') {
        reads += 1;
        await previewReady;
        await route.fulfill({
          json: launched
            ? { launched: true, applicationCount: 0, positions: [] }
            : preview,
        });
        return;
      }
      writes += 1;
      expect(route.request().postDataJSON()).toEqual({ confirm: true });
      await launchReady;
      launched = true;
      await route.fulfill({
        status: 409,
        json: { code: 'BONUS_ALREADY_LAUNCHED' },
      });
    });
    try {
      await openHydrated(page, PAGE);
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect(launchButton(page)).toHaveCount(0);
      releasePreview();
      await expect(launchButton(page)).toBeEnabled();

      await forEachTheme(page, async (theme) => {
        await openHydrated(page, PAGE);
        await launchButton(page).click();
        const modal = launchDialog(page);
        const positions = modal.getByRole('list', { name: t.launch.positions });
        await expect(positions.getByRole('listitem')).toHaveCount(2);
        for (const position of preview.positions) {
          const entry = positions
            .getByRole('listitem')
            .filter({ hasText: position.positionName });
          await expect(entry).toContainText(
            t.launch.positionCount.replace(
              '{count}',
              String(position.applicationCount),
            ),
          );
          await expect(entry.getByText(t.launch.missingAmount)).toHaveCount(
            position.hasAmount ? 0 : 1,
          );
        }
        await checkAccessibility(page, testInfo);
        if (viewportOf(testInfo) === 'desktop' || theme === 'light')
          await captureScreen(
            page,
            testInfo,
            `504-admin-bonus-launch-preview-${viewportOf(testInfo)}-${theme}.png`,
            'phase-4',
          );
        await modal
          .getByRole('button', { name: messages.common.cancel, exact: true })
          .click();
        await expect(modal).toHaveCount(0);
        await expect(launchButton(page)).toBeFocused();
      });

      await launchButton(page).click();
      const confirm = launchDialog(page).getByRole('button', {
        name: t.launch.button,
        exact: true,
      });
      await confirm.dblclick();
      await expect(confirm).toHaveAttribute('aria-busy', 'true');
      await confirm.press('Enter');
      await expect.poll(() => writes).toBe(1);
      await page.keyboard.press('Escape');
      await expect(launchDialog(page)).toBeVisible();
      releaseLaunch();
      await expect(launchDialog(page)).toHaveCount(0);
      await expect(launchButton(page)).toHaveCount(0);
      await expect(page.locator('#bonus-search')).toBeFocused();
      await expect(toastWith(page, t.launch.alreadyLaunched)).toBeVisible();
      expect(writes).toBe(1);
    } finally {
      releasePreview();
      releaseLaunch();
    }
  });

  test('blocks confirmation after MFA expires and keeps the verification return route', async ({
    page,
  }, testInfo) => {
    await installFixedClock(page);
    let writes = 0;
    await page.route(`${API}/launch`, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: preview });
        return;
      }
      writes += 1;
      await route.fulfill({ status: 401, json: { code: 'MFA_REQUIRED' } });
    });
    await openHydrated(page, PAGE);
    await launchButton(page).click();
    const modal = launchDialog(page);
    const confirm = modal.getByRole('button', {
      name: t.launch.button,
      exact: true,
    });
    await confirm.click();
    await expect(
      modal.getByRole('link', { name: messages.settings.common.mfaVerify }),
    ).toHaveAttribute('href', '/mfa/verify?next=%2Fsettings%2Fbonuses');
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await confirm.press('Enter');
    await checkAccessibility(page, testInfo);
    expect(writes).toBe(1);
    await modal
      .getByRole('button', { name: messages.common.cancel, exact: true })
      .click();
    await expect(launchButton(page)).toBeFocused();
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
