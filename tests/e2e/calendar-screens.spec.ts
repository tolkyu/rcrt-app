import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import type { Calendar } from '../../lib/schemas/calendar';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { calendarEvent, IDS } from '../unit/calendar/fixtures';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = messages.calendar;
const WEEK = '/calendar?date=2026-11-18';
const NAME = 'Дмитро Литвин';

const ITEMS: Calendar['items'] = [
  calendarEvent({
    interviewId: IDS.second,
    candidateName: 'Ірина Мельник',
    kind: 'SCREENING',
    status: 'COMPLETED',
    startsAt: '2026-11-18T07:00:00.000Z',
    durationMinutes: 45,
    participants: [calendarEvent().participants[0]!],
  }),
  calendarEvent(),
  calendarEvent({
    interviewId: IDS.application,
    candidateName: 'Олександр Бондаренко-Вишневецький',
    status: 'RESCHEDULE_PENDING',
    reschedulePending: true,
    startsAt: '2026-11-18T12:00:00.000Z',
  }),
  calendarEvent({
    interviewId: IDS.candidate,
    candidateName: 'Тарас Шевчук',
    status: 'NO_SHOW_CANDIDATE',
    startsAt: '2026-11-19T09:00:00.000Z',
  }),
];

const mock = (page: Page, status: number, body: object) =>
  page.route('**/api/v1/calendar?**', (route) =>
    route.fulfill({ status, json: body }),
  );

async function events(page: Page) {
  const response = await page.request.get('/api/v1/verticals');
  const { items } = (await response.json()) as {
    items: { id: string; name: string }[];
  };
  const vertical = items.find((item) => item.name === 'Гемблінг')!;
  return ITEMS.map((item) => ({
    ...item,
    vertical: { id: vertical.id, name: vertical.name },
  }));
}

async function shot(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  prepare: () => Promise<void>,
) {
  await forEachTheme(page, async (theme) => {
    await prepare();
    await expectNoWallClock(page);
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `313-${role}-calendar-${state}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      { deviceViewport: true },
    );
  });
}

const rows = (page: Page) => page.locator('[data-calendar-event]');
const openList = async (page: Page, path = WEEK) => {
  await openHydrated(page, path);
  await expect(rows(page).filter({ hasText: NAME })).toBeVisible();
};

for (const [role, email] of [
  ['recruiter', 'recruiter1.gambling@demo'],
  ['team-lead', 'vasyl.tl@demo'],
  ['hr', 'hr@demo'],
] as const) {
  test.describe(role, () => {
    test.use({ storageState: sessionFile(email) });
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await installFixedClock(page);
    });

    test(`captures the list and the panel for ${role} [SHOT-01..03]`, async ({
      page,
    }, info) => {
      await mock(page, 200, { items: await events(page), truncated: false });
      await shot(page, info, role, 'list', () => openList(page));
      await shot(page, info, role, 'filtered-empty', async () => {
        await openHydrated(
          page,
          `${WEEK}&type=SCREENING&participant=${IDS.lead}`,
        );
        await expect(page.getByText(t.emptyFiltered)).toBeVisible();
      });
      await shot(page, info, role, 'panel', async () => {
        await openList(page, `${WEEK}&event=${IDS.interview}`);
        await expect(
          page.getByRole('dialog', { name: t.panel.title }),
        ).toContainText(NAME);
      });
    });

    test(`captures the filters and the states for ${role}`, async ({
      page,
    }, info) => {
      await mock(page, 200, { items: await events(page), truncated: true });
      await shot(page, info, role, 'truncated', async () => {
        await openList(page);
        await expect(page.getByText(t.truncated)).toBeVisible();
      });
      if (viewportOf(info) === 'mobile') {
        await shot(page, info, role, 'filters', async () => {
          await openList(page);
          await page
            .getByRole('button', { name: t.filtersButton, exact: true })
            .click();
          await expect(
            page.getByRole('dialog', { name: t.filtersButton }),
          ).toBeVisible();
        });
        await shot(page, info, role, 'row-actions', async () => {
          await openList(page);
          await page
            .getByRole('button', {
              name: t.rowActions.replace('{name}', NAME),
            })
            .click();
          await expect(page.getByRole('dialog', { name: NAME })).toBeVisible();
        });
      }
    });

    test(`captures the empty week and the failure for ${role}`, async ({
      page,
    }, info) => {
      await mock(page, 200, { items: [], truncated: false });
      await shot(page, info, role, 'empty', async () => {
        await openHydrated(page, WEEK);
        await expect(
          page
            .getByText(viewportOf(info) === 'mobile' ? t.emptyDay : t.emptyWeek)
            .filter({ visible: true }),
        ).toBeVisible();
      });
      await page.unroute('**/api/v1/calendar?**');
      await mock(page, 500, { code: 'INTERNAL' });
      await shot(page, info, role, 'error', async () => {
        await openHydrated(page, WEEK);
        await page.getByRole('button', { name: t.next }).click();
        await expect(
          page
            .getByRole('alert')
            .filter({ hasText: messages.states.errorTitle }),
        ).toBeVisible({ timeout: 20_000 });
      });
    });
  });
}
