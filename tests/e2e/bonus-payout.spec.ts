import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { BonusPartList } from '../../lib/schemas/bonus-parts';
import messages from '../../messages/uk.json' with { type: 'json' };
import { blockChunksContaining } from '../support/lazy-chunks';
import { checkAccessibility } from '../support/accessibility';
import { captureScreen, installFixedClock } from './screens';
import { sessionFile, MUTATION_HEADERS } from '../support/e2e-session';
const t = messages.bonusParts.payout;
test('Finance marks one earned part and undoes it with a reason [BONUS-13]', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    storageState: sessionFile('finance@demo'),
    viewport: testInfo.project.use.viewport,
  });
  const page = await context.newPage();
  const list = await context.request.get('/api/v1/bonus/parts?state=EARNED');
  expect(list.status()).toBe(200);
  const data: BonusPartList = await list.json();
  const part = data.items.find((item) => item.kind === 'DAY_30');
  if (!part) throw new Error('QA seed needs an earned DAY_30 bonus');
  let paid = false;
  try {
    await installFixedClock(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/statistics/bonuses?state=EARNED');
    const label = t.select
      .replace('{number}', part.candidate.number)
      .replace('{part}', messages.bonusParts.kinds[part.kind]);
    await page.getByRole('checkbox', { name: label, exact: true }).check();
    await page.locator('#parts-month').fill('2026-12');
    await expect(
      page.getByRole('button', { name: t.mark, exact: true }),
    ).toHaveCount(0);
    await page.locator('#parts-month').fill('');
    await expect(
      page.getByRole('button', { name: t.mark, exact: true }),
    ).toBeDisabled();
    await page.getByRole('checkbox', { name: label, exact: true }).check();

    await page.getByRole('button', { name: t.mark, exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(t.month)).toHaveValue(/^\d{4}-\d{2}$/);
    await checkAccessibility(page, testInfo);
    const viewport = testInfo.project.name.endsWith('mobile')
      ? 'mobile'
      : 'desktop';
    const capture = testInfo.outputPath(
      `505-finance-bonus-payout-${viewport}-light.png`,
    );
    await page.screenshot({ path: capture });
    await testInfo.attach('payout', {
      path: capture,
      contentType: 'image/png',
    });
    if (viewport === 'desktop') {
      await page.keyboard.press('Escape');
      await context.addCookies([
        { name: 'theme', value: 'dark', url: page.url() },
      ]);
      await page.reload();
      await page.getByRole('checkbox', { name: label, exact: true }).check();
      await page.getByRole('button', { name: t.mark, exact: true }).click();
      await expect(dialog).toBeVisible();
      const dark = testInfo.outputPath(
        '505-finance-bonus-payout-desktop-dark.png',
      );
      await page.screenshot({ path: dark });
      await testInfo.attach('payout-dark', {
        path: dark,
        contentType: 'image/png',
      });
    }
    await dialog.getByRole('button', { name: t.confirm, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const result = await context.request.get('/api/v1/bonus/parts?state=PAID');
    const rows: BonusPartList = await result.json();
    expect(rows.items.some((item) => item.id === part.id)).toBe(true);
    paid = true;
    await page.goto('/statistics/bonuses?state=PAID');
    const container = page
      .locator('tbody tr, main ul > li')
      .filter({ hasText: part.candidate.fullName ?? part.candidate.number });
    await container.getByRole('button', { name: t.undo, exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole('textbox')
      .fill('Помилкова позначка під час перевірки H2');
    await checkAccessibility(page, testInfo);
    if (viewport === 'desktop') {
      await captureScreen(
        page,
        testInfo,
        '506-finance-bonus-undo-desktop-dark.png',
        'phase-4',
      );
      await page.keyboard.press('Escape');
      await context.addCookies([
        { name: 'theme', value: 'light', url: page.url() },
      ]);
      await page.reload();
      await container
        .getByRole('button', { name: t.undo, exact: true })
        .click();
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole('textbox')
        .fill('Помилкова позначка під час перевірки H2');
      await checkAccessibility(page, testInfo);
    }
    await captureScreen(
      page,
      testInfo,
      `506-finance-bonus-undo-${viewport}-light.png`,
      'phase-4',
    );

    await dialog.getByRole('button', { name: t.confirm, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    paid = false;
    const final = await context.request.get('/api/v1/bonus/parts?state=EARNED');
    const restored: BonusPartList = await final.json();
    expect(restored.items.some((item) => item.id === part.id)).toBe(true);
  } finally {
    const cleanupRead = await context.request.get(
      '/api/v1/bonus/parts?state=PAID',
    );
    const cleanupRows: BonusPartList = await cleanupRead.json();
    paid = cleanupRows.items.some((item) => item.id === part.id);
    if (paid) {
      const cleanup = await context.request.post(
        '/api/v1/bonus/parts/undo-paid',
        {
          headers: { ...MUTATION_HEADERS, 'Idempotency-Key': randomUUID() },
          data: { partIds: [part.id], reason: 'Відновлення QA-фікстури H2' },
        },
      );
      expect(cleanup.status()).toBe(200);
    }
    await context.close();
  }
});

test('Recruiter and Head Recruiter have no payout controls [BONUS-13]', async ({
  browser,
}, testInfo) => {
  for (const email of [
    'recruiter1.gambling@demo',
    'head.recruiter.gambling@demo',
  ] as const) {
    const context = await browser.newContext({
      storageState: sessionFile(email),
      viewport: testInfo.project.use.viewport,
    });
    try {
      const page = await context.newPage();
      await page.goto('/statistics/bonuses?state=EARNED');
      await expect(
        page.getByRole('heading', {
          name: messages.bonusParts.tab,
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: t.mark, exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: t.undo, exact: true }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test('a failed payout dialog chunk retries without any write [BONUS-13]', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    storageState: sessionFile('finance@demo'),
    viewport: testInfo.project.use.viewport,
  });
  const page = await context.newPage();
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/bonus/parts/'))
      writes.push(request.url());
  });
  try {
    const blocked = await blockChunksContaining(page, 'payout-month');
    await page.goto('/statistics/bonuses?state=EARNED');
    await page.getByRole('button', { name: t.loaded, exact: true }).click();
    await page.getByRole('button', { name: t.mark, exact: true }).click();
    await expect(page.getByText(t.error, { exact: true })).toBeVisible();
    expect(blocked.length).toBeGreaterThan(0);
    await page.unroute('**/_next/static/chunks/**');
    await page.getByRole('button', { name: t.mark, exact: true }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    expect(writes).toEqual([]);
  } finally {
    await context.close();
  }
});
