import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import type { Calendar } from '../../lib/schemas/calendar';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import { calendarEvent, IDS, polygraphEvent } from '../unit/calendar/fixtures';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = messages.calendar;
const WEEK = '/calendar?view=list&date=2026-11-18';
const GRID = '/calendar?view=week&date=2026-11-18';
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

async function events(page: Page, source: Calendar['items'] = ITEMS) {
  const response = await page.request.get('/api/v1/verticals');
  const { items } = (await response.json()) as {
    items: { id: string; name: string }[];
  };
  const vertical = items.find((item) => item.name === 'Гемблінг')!;
  return source.map((item) => ({
    ...item,
    vertical: { id: vertical.id, name: vertical.name },
  }));
}

const crowd = (items: Calendar['items']) => [
  ...items,
  ...['Анна Коваль', 'Богдан Лисенко', 'Віра Ткаченко', 'Глеб Мороз'].map(
    (candidateName, index) => ({
      ...items[1]!,
      interviewId: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${index}`,
      candidateName,
      startsAt: '2026-11-19T12:00:00.000Z',
    }),
  ),
  {
    ...items[1]!,
    interviewId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    candidateName: 'Ранній Кандидат',
    startsAt: '2026-11-17T05:00:00.000Z',
    durationMinutes: 15,
  },
  {
    ...items[1]!,
    interviewId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
    candidateName: 'Суботній Кандидат',
    startsAt: '2026-11-21T09:00:00.000Z',
    durationMinutes: 180,
  },
];

async function shot(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  prepare: () => Promise<void>,
  series = '313',
) {
  await forEachTheme(page, async (theme) => {
    await prepare();
    await expectNoWallClock(page);
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `${series}-${role}-calendar-${state}-${viewportOf(info)}-${theme}.png`,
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

    test(`captures the hour grid for ${role} [SHOT-01..03]`, async ({
      page,
    }, info) => {
      const items = await events(page);
      await mock(page, 200, { items, truncated: false });
      await shot(page, info, role, 'week', () => openList(page, GRID));
      await shot(page, info, role, 'day', () =>
        openList(page, GRID.replace('week', 'day')),
      );
      await shot(page, info, role, 'week-panel', async () => {
        await openList(page, `${GRID}&event=${IDS.interview}`);
        await expect(
          viewportOf(info) === 'mobile'
            ? page.getByRole('dialog', { name: t.panel.title })
            : page.getByRole('region', { name: t.panel.title }),
        ).toContainText(NAME);
      });
      await page.unroute('**/api/v1/calendar?**');
      await mock(page, 200, { items: crowd(items), truncated: false });
      await shot(page, info, role, 'week-overlap', async () => {
        await openList(page, GRID);
        await expect(
          page.getByRole('checkbox', { name: t.weekends }),
        ).toHaveCount(0);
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

const PEOPLE = [
  ...polygraphEvent().participants,
  {
    userId: IDS.recruiter,
    name: 'Наталія Бондар',
    role: 'HEAD_HR' as const,
    organiser: false,
  },
];

const SESSIONS: Calendar['items'] = [
  polygraphEvent({
    polygraphId: IDS.second,
    candidateName: 'Ірина Мельник',
    status: 'COMPLETED',
    startsAt: '2026-11-18T07:00:00.000Z',
  }),
  polygraphEvent({ candidateName: NAME, participants: PEOPLE }),
  polygraphEvent({
    polygraphId: IDS.candidate,
    candidateName: 'Тарас Шевчук',
    status: 'NO_SHOW_CANDIDATE',
    startsAt: '2026-11-19T09:00:00.000Z',
    place: 'Львів, проспект Вʼячеслава Чорновола, 45, корпус 2, поверх 3',
  }),
];

for (const [role, email] of [
  ['hr', 'hr@demo'],
  ['recruiter', 'recruiter1.gambling@demo'],
] as const) {
  test.describe(`${role} polygraph`, () => {
    test.use({ storageState: sessionFile(email) });
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await installFixedClock(page);
    });

    test(`captures the sessions for ${role} [UI-04, SHOT-01..03]`, async ({
      page,
    }, info) => {
      const items = await events(page, SESSIONS);
      await mock(page, 200, { items, truncated: false });
      const capture = (state: string, prepare: () => Promise<void>) =>
        shot(page, info, role, `polygraph-${state}`, prepare, '409');
      await capture('list', () => openList(page));
      await capture('week', () => openList(page, GRID));
      await capture('day', () => openList(page, GRID.replace('week', 'day')));
      await capture('panel', async () => {
        await openList(page, `${WEEK}&event=${IDS.head}`);
        await expect(
          page.getByRole('dialog', { name: t.panel.title }),
        ).toContainText(messages.common.roles.HEAD_HR);
      });
    });
  });
}
