import { expect, test } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { captureScreen, forEachTheme } from './screens';

const t = messages.shell;

test.use({ storageState: sessionFile('admin@demo') });

test('keyboard opening moves focus into navigation, Escape restores its trigger, and navigation closes it [UI-04..07]', async ({
  page,
  isMobile,
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('/settings/verticals');
  if (isMobile) {
    const nav = page.getByRole('navigation', { name: t.mobileNav });
    await expect(nav.getByRole('link')).toHaveText([
      messages.nav.home,
      messages.nav.vacancies,
      messages.nav.candidates,
      messages.nav.calendar,
    ]);
    const more = nav.getByRole('button', { name: t.more });
    await more.click();
    const sheet = page.getByRole('dialog', { name: t.moreTitle });
    await sheet
      .getByRole('link', { name: messages.nav.profile, exact: true })
      .click();
    await expect(page).toHaveURL(/\/profile$/);
    await more.click();
    const settings = sheet.getByRole('link', {
      name: messages.nav.settings,
      exact: true,
    });
    expect((await settings.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await settings.click();
    await expect(page).toHaveURL(/\/settings\/users$/);
    await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await forEachTheme(page, async (theme) => {
      await page.goto('/settings/verticals');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: messages.settings.verticals.title,
        }),
      ).toBeVisible();
      await captureScreen(
        page,
        testInfo,
        `07-admin-navigation-direct-mobile-${theme}.png`,
      );
    });
    return;
  }
  const trigger = page.getByRole('button', {
    name: t.openMenu,
    exact: true,
    includeHidden: true,
  });
  const dialog = page.getByRole('dialog', {
    name: t.menuTitle,
    exact: true,
  });
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await trigger.focus();
  await trigger.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const profile = dialog.getByRole('link', {
    name: messages.nav.profile,
    exact: true,
  });
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await expect(dialog.getByRole('link')).toHaveText([
    messages.nav.home,
    messages.nav.vacancies,
    messages.nav.candidates,
    messages.nav.calendar,
    messages.nav.statistics,
    messages.nav.profile,
    messages.nav.settings,
  ]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.press('Enter');
  await profile.press('Enter');
  await expect(page).toHaveURL(/\/profile$/);
  await expect(dialog).toHaveCount(0);

  await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await forEachTheme(page, async (theme) => {
    await page.goto('/settings/verticals');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.settings.verticals.title,
      }),
    ).toBeVisible();
    await expect(
      page.getByText('30.10.2026').filter({ visible: true }),
    ).toHaveCount(2);
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(':focus')).toHaveCount(1);
    const file = `07-admin-navigation-open-tablet-${theme}.png`;
    await captureScreen(page, testInfo, file);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
});

test('«Кандидати» is a navigation section that opens the list and stays current on a candidate card [CAND-04-1, CAND-04-2, UI-04]', async ({
  page,
  isMobile,
}) => {
  await openHydrated(page, '/profile');
  const nav = isMobile
    ? page.getByRole('navigation', { name: t.mobileNav })
    : page.getByRole('navigation', { name: t.mainNav });
  const link = nav.getByRole('link', {
    name: messages.nav.candidates,
    exact: true,
  });
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute('aria-current', 'page');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await link.click();
  await expect(page).toHaveURL(/\/candidates$/);
  await expect(link).toHaveAttribute('aria-current', 'page');
  await page.locator('[data-slot="candidate-name"]:visible').first().click();
  await expect(page).toHaveURL(/\/candidates\/[0-9a-f-]{36}$/);
  await expect(link).toHaveAttribute('aria-current', 'page');
  await expect(
    nav.getByRole('link', { name: messages.nav.vacancies, exact: true }),
  ).not.toHaveAttribute('aria-current', 'page');
});
