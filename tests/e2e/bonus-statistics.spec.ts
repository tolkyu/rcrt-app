import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
const t = messages.bonusParts;

test('Finance statistics has filters, four totals and only permitted navigation [BONUS-14, D21]', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    storageState: sessionFile('finance@demo'),
    viewport: testInfo.project.use.viewport,
  });
  const page = await context.newPage();
  try {
    await page.goto('/statistics/bonuses');
    await expect(
      page.getByRole('heading', { name: t.title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: t.tab, exact: true }),
    ).toBeVisible();
    await expect(page.locator('#parts-recipientId')).toBeVisible();
    await expect(page.locator('#parts-sort')).toBeVisible();
    for (const label of Object.values(t.states))
      await expect(page.locator('main dl').first()).toContainText(label);
    const nav = page
      .getByRole('navigation')
      .filter({
        has: page.getByRole('link', {
          name: messages.nav.statistics,
          exact: true,
        }),
      })
      .first();
    await expect(nav.getByRole('link')).toHaveText([
      messages.nav.statistics,
      messages.nav.profile,
    ]);
    await page.locator('#parts-sort').press('Enter');
    await page
      .getByRole('option', { name: t.recipientSort, exact: true })
      .click();
    await expect(page).toHaveURL(/sort=recipient/);
    await expect(page.getByText(t.loading, { exact: true })).toHaveCount(0);
    if (testInfo.project.name.endsWith('mobile'))
      await expect(page.locator('main ul').first()).toBeVisible();
    else await expect(page.getByRole('table')).toBeVisible();
    await expect(page.locator('main a[href^="/candidates/"]')).toHaveCount(0);
    const screenshot = testInfo.outputPath('bonus-statistics.png');
    await page.screenshot({ path: screenshot, fullPage: true });
    await testInfo.attach('bonus-statistics', {
      path: screenshot,
      contentType: 'image/png',
    });
    await page.locator('#parts-month').fill('2026-12');
    await expect(page).toHaveURL(/payoutMonth=2026-12/);
    await expect(page.getByText(t.error, { exact: true })).toHaveCount(0);
    await checkAccessibility(page, testInfo);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  } finally {
    await context.close();
  }
});

test('Recruiter has own-only controls and URL filters survive reload [BONUS-14]', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    storageState: sessionFile('recruiter1.gambling@demo'),
    viewport: testInfo.project.use.viewport,
  });
  const page = await context.newPage();
  try {
    await page.goto('/statistics/bonuses?payoutMonth=2026-12');
    await expect(page.locator('#parts-month')).toHaveValue('2026-12');
    for (const id of ['parts-recipientId', 'parts-verticalId', 'parts-sort'])
      await expect(page.locator(`#${id}`)).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#parts-month')).toHaveValue('2026-12');
    await checkAccessibility(page, testInfo);
  } finally {
    await context.close();
  }
});

test('HR, Head HR and Team Lead cannot open bonus statistics [BONUS-14]', async ({
  browser,
}) => {
  for (const email of ['hr@demo', 'head.hr@demo', 'vasyl.tl@demo'] as const) {
    const context = await browser.newContext({
      storageState: sessionFile(email),
    });
    try {
      const page = await context.newPage();
      const response = await page.goto('/statistics/bonuses');
      expect(response?.status()).toBe(404);
      await expect(
        page.getByRole('heading', { name: t.title, exact: true }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});
