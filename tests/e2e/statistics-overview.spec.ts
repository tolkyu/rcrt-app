import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import {
  statisticsFunnelSchema,
  statisticsSummarySchema,
} from '../../lib/schemas/statistics';
import { sessionFile } from '../support/e2e-session';
import { checkAccessibility } from '../support/accessibility';
import { forEachTheme } from './screens';

const t = messages.statistics;
test.use({ storageState: sessionFile('admin@demo') });

test('three live KPI, canonical periods, date errors and accessible responsive filters [STAT-09]', async ({
  page,
}, testInfo) => {
  const search = 'period=CUSTOM&from=2026-12-01&to=2026-12-19';
  await page.goto(`/statistics?${search}`);
  const response = await page.request.get(
    `/api/v1/statistics/overview/summary?${search}`,
  );
  expect(response.status()).toBe(200);
  const summary = statisticsSummarySchema.parse(await response.json());
  const numbers = page.getByRole('region', { name: t.numbers });
  await expect(numbers.locator('dt')).toHaveCount(3);
  for (const metric of ['added', 'hired', 'passed'] as const) {
    const card = numbers
      .locator('dl > div')
      .filter({ has: page.locator('dt', { hasText: t.cards[metric] }) });
    await expect(card.locator('dd').first()).toHaveText(
      summary[metric].value.toLocaleString('uk-UA'),
    );
  }
  const funnelResponse = await page.request.get(
    `/api/v1/statistics/overview/funnel?${search}`,
  );
  expect(funnelResponse.status()).toBe(200);
  const funnelData = statisticsFunnelSchema.parse(await funnelResponse.json());
  const funnel = page.getByRole('region', { name: t.funnel });
  if (funnelData.base > 0) {
    await expect(funnel.getByRole('listitem')).toHaveCount(8);
    for (const [index, step] of funnelData.steps.entries()) {
      await expect(funnel.getByRole('listitem').nth(index)).toContainText(
        step.value.toLocaleString('uk-UA'),
      );
    }
  } else {
    await expect(funnel.getByText(t.empty)).toBeVisible();
  }
  await expect(page.getByLabel(t.from, { exact: true })).toHaveValue(
    '2026-12-01',
  );
  await page.getByText(t.filters, { exact: true }).last().click();
  await expect(
    page.getByRole('combobox', { name: t.filterLabels.verticalId }),
  ).toBeVisible();
  await checkAccessibility(page, testInfo);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel(t.from, { exact: true }).fill('2026-12-20');
  await page.getByRole('button', { name: t.apply, exact: true }).click();
  await expect(
    page.getByText(t.dateErrors.after_end, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(t.from, { exact: true })).toBeFocused();
  await expect(numbers.locator('dt')).toHaveCount(3);
  await expect(page).toHaveURL(new RegExp(search.replaceAll('&', '\\&')));
  await page.getByLabel(t.from, { exact: true }).fill('2026-12-01');
  await page.getByRole('button', { name: t.apply, exact: true }).click();
  await expect(
    page.getByText(t.dateErrors.after_end, { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('link', { name: t.tabs.recruiters, exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/statistics/recruiters\\?${search}$`),
  );
  await page.getByRole('link', { name: t.tabs.overview, exact: true }).click();
  await expect(numbers.locator('dt')).toHaveCount(3);
});

for (const email of ['vasyl.tl@demo', 'hr@demo', 'head.hr@demo'] as const) {
  test(`${email} cannot open statistics or its summary API [STAT-07, VIS-03]`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      storageState: sessionFile(email),
    });
    try {
      const page = await context.newPage();
      const response = await page.goto('/statistics');
      expect(response?.status()).toBe(404);
      const api = await context.request.get(
        '/api/v1/statistics/overview/summary',
      );
      expect(api.status()).toBe(404);
      expect(
        (
          await context.request.get('/api/v1/statistics/overview/funnel')
        ).status(),
      ).toBe(404);
      await page.goto('/profile');
      await expect(
        page.getByRole('link', { name: messages.nav.statistics, exact: true }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}

test('cohort funnel shows real cumulative counts and shares [STAT-02]', async ({
  page,
}, testInfo) => {
  const search = 'period=CUSTOM&from=2026-01-01&to=2026-12-31';
  const response = await page.request.get(
    `/api/v1/statistics/overview/funnel?${search}`,
  );
  expect(response.status()).toBe(200);
  const data = statisticsFunnelSchema.parse(await response.json());
  expect(data.base).toBeGreaterThan(0);
  await page.goto(`/statistics?${search}`);
  const funnel = page.getByRole('region', { name: t.funnel });
  const steps = funnel.getByRole('listitem');
  await expect(steps).toHaveCount(8);
  for (const [index, step] of data.steps.entries()) {
    await expect(steps.nth(index)).toContainText(
      messages.candidates.stages[step.stage],
    );
    await expect(steps.nth(index)).toContainText(
      step.value.toLocaleString('uk-UA'),
    );
    await expect(steps.nth(index)).toContainText(
      `(${Math.round((step.value / data.base) * 100)} %)`,
    );
    expect(step.value).toBeLessThanOrEqual(
      index === 0 ? data.base : data.steps[index - 1]!.value,
    );
  }
  await forEachTheme(page, async () => {
    await page.reload();
    await expect(steps).toHaveCount(8);
    await checkAccessibility(page, testInfo);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});
