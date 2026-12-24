import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { blockChunksContaining } from '../support/lazy-chunks';
import type { Calendar } from '../../lib/schemas/calendar';
import { kyivDate } from '../../lib/kyiv-date';
import { viewportOf } from './screens';
import {
  advance,
  candidateName,
  cleanup,
  MEET,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const t = messages.calendar;
const RECRUITER = 'recruiter1.gambling@demo';
const DAY = '2026-11-16';
const WEEK = `/calendar?date=${DAY}`;

const seeded: Seeded[] = [];
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  for (const item of seeded.splice(0)) await cleanup(item);
});

async function seed(
  info: TestInfo,
  label: string,
  to: 'IN_WORK' | 'SUBMITTED_TO_TL' = 'IN_WORK',
) {
  const name = candidateName(info, label);
  const item = await seedApplication(RECRUITER, name);
  seeded.push(item);
  await advance(RECRUITER, item.applicationId, to);
  return { ...item, name };
}

const rowOf = (page: Page, name: string) =>
  page.locator('[data-calendar-event]').filter({ hasText: name });
const openButton = (page: Page, name: string) =>
  rowOf(page, name).locator('button[aria-expanded]:not([aria-label])');
const panelOf = (page: Page) =>
  page.getByRole('dialog', { name: t.panel.title });

const DEMO_WINDOWS = [
  ['2026-09-07', '2026-10-18'],
  ['2026-10-19', '2026-11-29'],
  ['2026-11-30', '2027-01-10'],
] as const;

async function demoEvent(page: Page, kind: 'SCREENING' | 'TL_INTERVIEW') {
  for (const [from, to] of DEMO_WINDOWS) {
    const response = await page.request.get(
      `/api/v1/calendar?from=${from}&to=${to}`,
    );
    expect(response.status()).toBe(200);
    const { items } = (await response.json()) as Calendar;
    const found = items.find(
      (item) => item.kind === kind && !item.candidateName.includes('календар'),
    );
    if (found) return found;
  }
  return null;
}

async function expectWeekMatchesApi(
  page: Page,
  event: Calendar['items'][number],
) {
  const day = kyivDate(new Date(event.startsAt));
  const monday = new Date(day);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  await openHydrated(page, `/calendar?date=${day}`);
  const response = await page.request.get(
    `/api/v1/calendar?from=${monday.toISOString().slice(0, 10)}&to=${sunday.toISOString().slice(0, 10)}`,
  );
  const { items } = (await response.json()) as Calendar;
  await expect
    .poll(() =>
      page
        .locator('[data-calendar-event]')
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute('data-calendar-event')).sort(),
        ),
    )
    .toEqual(items.map((item) => item.interviewId).sort());
}

test.describe('recruiter', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('opens a screening from the list, downloads it and returns to the row [UI-04, PIPE-04]', async ({
    page,
  }, info) => {
    const item = await seed(info, 'календар панель');
    await page.clock.install({ time: new Date(FIXED_CLOCK_ISO) });
    await openHydrated(page, WEEK);
    await expect(rowOf(page, item.name)).toContainText('11:00');
    await checkAccessibility(page, info);
    await openButton(page, item.name).click();
    const panel = panelOf(page);
    await expect(panel).toContainText(item.name);
    await expect(page).toHaveURL(/[?&]event=[0-9a-f-]{36}/);
    await expect(
      panel.getByRole('link', { name: t.panel.join }),
    ).toHaveAttribute('href', MEET);
    await expect(
      panel.getByRole('link', { name: t.panel.openCard }),
    ).toHaveAttribute(
      'href',
      `/candidates/${item.candidateId}?app=${item.applicationId}`,
    );
    await checkAccessibility(page, info);
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: t.panel.addToCalendar }).click();
    expect((await download).suggestedFilename()).toBe('interview.ics');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page).not.toHaveURL(/event=/);
    await expect(openButton(page, item.name)).toBeFocused();
  });

  test('keeps the deep link and the filters in the URL', async ({
    page,
  }, info) => {
    const item = await seed(info, 'календар посилання');
    await openHydrated(page, WEEK);
    await openButton(page, item.name).click();
    await expect(panelOf(page)).toBeVisible();
    await page.reload();
    await expect(panelOf(page)).toContainText(item.name);
    await openHydrated(page, `${WEEK}&type=TL_INTERVIEW`);
    await expect(rowOf(page, item.name)).toHaveCount(0);
    await page
      .getByRole('button', { name: t.reset })
      .filter({ visible: true })
      .click();
    await expect(rowOf(page, item.name)).toBeVisible();
    await expect(page).not.toHaveURL(/type=/);
  });

  test('keeps the list and offers a retry when the panel chunk fails [PERF-04]', async ({
    page,
  }, info) => {
    const item = await seed(info, 'календар чанк');
    const blocked = await blockChunksContaining(page, 'panel.organiser');
    await openHydrated(page, WEEK);
    await openButton(page, item.name).click();
    const alert = page
      .getByRole('alert')
      .filter({ hasText: messages.states.errorTitle });
    await expect(alert).toBeVisible({ timeout: 20_000 });
    expect(blocked.length).toBeGreaterThan(0);
    await expect(rowOf(page, item.name)).toBeVisible();
    await expect(panelOf(page)).toHaveCount(0);
    await page.unroute('**/_next/static/chunks/**');
    await alert.getByRole('button', { name: messages.common.retry }).click();
    await expect(panelOf(page)).toContainText(item.name);
  });

  test('loads without a layout shift and fits 320 px [PERF-04, A-46]', async ({
    page,
  }, info) => {
    await seed(info, 'календар зсув');
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (!Reflect.get(entry, 'hadRecentInput'))
            document.documentElement.dataset.shift = String(
              Number(document.documentElement.dataset.shift ?? 0) +
                Number(Reflect.get(entry, 'value')),
            );
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await openHydrated(page, WEEK);
    await page.waitForLoadState('networkidle');
    expect(
      Number(
        await page.evaluate(() => document.documentElement.dataset.shift ?? 0),
      ),
    ).toBeLessThan(0.05);
    if (viewportOf(info) !== 'mobile') return;
    await page.setViewportSize({ width: 320, height: 700 });
    const small = await page
      .locator('#main button:visible, #main [role="combobox"]:visible')
      .evaluateAll((nodes) =>
        nodes
          .map((node) => ({
            text: node.textContent || node.getAttribute('aria-label'),
            box: node.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.height < 44 || box.width < 44)
          .map(({ text, box }) => `${text}: ${box.width}x${box.height}`),
      );
    expect(small).toEqual([]);
  });

  test('offers the row actions and the week strip on a phone [A-25]', async ({
    page,
  }, info) => {
    test.skip(viewportOf(info) !== 'mobile', 'mobile layout');
    const item = await seed(info, 'календар телефон');
    await openHydrated(page, WEEK);
    const more = page.getByRole('button', {
      name: t.rowActions.replace('{name}', item.name),
    });
    for (const target of [more, openButton(page, item.name)])
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await more.click();
    await expect(
      page.getByRole('dialog', { name: item.name }).getByRole('button', {
        name: t.panel.addToCalendar,
      }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page
      .getByRole('group', { name: t.week })
      .getByRole('button', { name: /17 листопада/ })
      .click();
    await expect(page).toHaveURL(/date=2026-11-17/);
    await expect(rowOf(page, item.name)).toBeHidden();
    await page.setViewportSize({ width: 320, height: 700 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});

test.describe('team lead', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('sees the recruiter summary of an own application [A-26]', async ({
    page,
  }, info) => {
    const item = await seed(info, 'календар тімлід', 'SUBMITTED_TO_TL');
    const early = await seed(info, 'календар ще не тімліда');
    await openHydrated(page, WEEK);
    await expect(rowOf(page, early.name)).toHaveCount(0);
    await openButton(page, item.name).click();
    await expect(panelOf(page)).toContainText(t.panel.summary);
  });

  test('sees the demo interviews exactly as the API returns them', async ({
    page,
  }) => {
    const event =
      (await demoEvent(page, 'TL_INTERVIEW')) ??
      (await demoEvent(page, 'SCREENING'));
    expect(event, 'no demo event visible to the Team Lead').not.toBeNull();
    await expectWeekMatchesApi(page, event!);
    await rowOf(page, event!.candidateName)
      .first()
      .locator('button[aria-expanded]:not([aria-label])')
      .click();
    await expect(panelOf(page)).toContainText(t.kindFull[event!.kind]);
  });
});

test.describe('hr', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('sees only applications that reached the polygraph [ADR-025 §6]', async ({
    page,
  }, info) => {
    const early = await seed(info, 'календар не для HR', 'SUBMITTED_TO_TL');
    await openHydrated(page, WEEK);
    await expect(rowOf(page, early.name)).toHaveCount(0);
    const event =
      (await demoEvent(page, 'TL_INTERVIEW')) ??
      (await demoEvent(page, 'SCREENING'));
    expect(event, 'no demo event visible to HR').not.toBeNull();
    await expectWeekMatchesApi(page, event!);
    await rowOf(page, event!.candidateName)
      .first()
      .locator('button[aria-expanded]:not([aria-label])')
      .click();
    await expect(panelOf(page)).toContainText(event!.vacancy.title);
  });
});

test.describe('finance', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('has no section and a 404 [ADR-025 §6]', async ({ page }) => {
    const response = await page.goto('/calendar');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: messages.nav.calendar, exact: true }),
    ).toHaveCount(0);
  });
});
