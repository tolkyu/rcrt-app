import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import type {
  PolygraphQueue,
  PolygraphQueueItem,
} from '../../lib/schemas/polygraph-queue';
import type { MyTasks, TaskItem } from '../../lib/schemas/tasks';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { waitForHydration } from '../support/hydration';
import {
  captureScreen,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';

const t = messages.dashboard.tasks;
const TASKS_URL = '**/api/v1/me/tasks';

const base = (n: number, vacancy = 'Медіабаєр — Facebook') => ({
  applicationId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateId: `11111111-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateName: [
    'Катерина Бойко',
    'Олександр Гнатюк',
    'Марія Савченко',
    'Андрій Литвиненко',
    'Ірина Мороз',
    'Дмитро Кравченко',
  ][n - 1]!,
  vacancyId: '22222222-0000-4000-8000-000000000001',
  vacancyTitle: vacancy,
  source: 'SYSTEM' as const,
  at: '2026-11-13T10:00:00.000Z',
});

const LEAD: TaskItem[] = [
  {
    ...base(1),
    kind: 'TL_DECISION',
    overdue: true,
    recruiterName: 'Олена Коваль',
    recruiterSummary:
      'Досвід у Facebook Ads три роки, готовий до відряджень, очікує 2500 доларів.',
  },
  {
    ...base(2),
    kind: 'TL_DECISION',
    overdue: false,
    recruiterName: 'Олена Коваль',
    recruiterSummary: null,
    at: '2026-11-16T07:00:00.000Z',
  },
  {
    ...base(3),
    kind: 'TL_RECORDED',
    outcome: 'ACCEPTED',
    actorName: 'Ірина Мельник',
    at: '2026-11-16T06:30:00.000Z',
  },
  {
    ...base(4),
    kind: 'TL_RECORDED',
    outcome: 'DECLINED',
    actorName: 'Ірина Мельник',
    at: '2026-11-15T09:00:00.000Z',
  },
];

const RECRUITER: TaskItem[] = [
  { ...base(1), kind: 'START_SCREENING' },
  {
    ...base(2),
    kind: 'HAND_OVER',
    meetMissing: true,
    at: '2026-11-17T09:00:00.000Z',
  },
  {
    ...base(3),
    kind: 'HAND_OVER',
    meetMissing: false,
    at: '2026-11-17T12:00:00.000Z',
  },
];

const SILENT: TaskItem[] = [
  { ...base(1), kind: 'TL_SILENT', teamLeadName: 'Василь Шевченко' },
  {
    ...base(2),
    kind: 'TL_SILENT',
    teamLeadName: 'Тарас Бондаренко',
    at: '2026-11-12T10:00:00.000Z',
  },
];

const interviewTask = (n: number, at = '2026-11-13T10:00:00.000Z') => ({
  ...base(n),
  at,
});

const LEAD_INTERVIEW: TaskItem[] = [
  { ...interviewTask(1), kind: 'ENTER_RESULT', overdue: true },
  { ...interviewTask(2, '2030-01-15T13:00:00.000Z'), kind: 'CONFIRM_TIME' },
  { ...interviewTask(3, '2030-01-16T09:00:00.000Z'), kind: 'REVIEW_TIME' },
];

const RECRUITER_INTERVIEW: TaskItem[] = [
  { ...interviewTask(1), kind: 'MARK_ATTENDANCE', overdue: true },
  {
    ...interviewTask(2, '2030-01-15T13:00:00.000Z'),
    kind: 'ANSWER_RESCHEDULE',
    overdue: false,
  },
  { ...interviewTask(3), kind: 'REAPPOINT', noShowBy: 'CANDIDATE' },
  { ...interviewTask(4), kind: 'SCHEDULE_INTERVIEW' },
];

const served = (items: TaskItem[], total = items.length): MyTasks => ({
  items,
  total,
});

const shot = (
  testInfo: TestInfo,
  role: string,
  state: string,
  theme: 'light' | 'dark',
  series = '301',
) =>
  `${series}-${role}-home-tasks-${state}-${viewportOf(testInfo)}-${theme}.png`;

const block = (page: Page) =>
  page.getByRole('region', { name: new RegExp(`^${t.title}`) });

async function capture(
  page: Page,
  testInfo: TestInfo,
  role: string,
  state: string,
  items: TaskItem[],
  series?: string,
) {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(TASKS_URL, (route) =>
    route.fulfill({ json: served(items) }),
  );
  await forEachTheme(page, async (theme) => {
    await page.goto('/home');
    if (items.length === 0) await expect(page.getByText(t.empty)).toBeVisible();
    else
      await expect(block(page).getByRole('listitem')).toHaveCount(
        Math.min(items.length, 5),
      );
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      shot(testInfo, role, state, theme, series),
      'phase-3',
    );
  });
}

const as = (user: E2EUser) => test.use({ storageState: sessionFile(user) });

test.describe('team lead', () => {
  as('vasyl.tl@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('screens: decisions and recorded decisions [UI-01, PIPE-09, D196]', async ({
    page,
  }, testInfo) => {
    await capture(page, testInfo, 'team-lead', 'with-tasks', LEAD);
  });

  test('screens: nothing waits [UI-01]', async ({ page }, testInfo) => {
    await capture(page, testInfo, 'team-lead', 'empty', []);
  });

  test('screens: a mention in a comment [CAND-04, D233]', async ({
    page,
  }, testInfo) => {
    await capture(
      page,
      testInfo,
      'team-lead',
      'mention',
      [
        { ...base(1), kind: 'MENTION', at: '2026-11-16T06:00:00.000Z' },
        ...LEAD.slice(1),
      ],
      '390',
    );
  });

  test('the block links each row to the candidate card and shows overdue as text with an icon [UI-01]', async ({
    page,
  }) => {
    await installFixedClock(page);
    await page.route(TASKS_URL, (route) =>
      route.fulfill({ json: served(LEAD) }),
    );
    await page.goto('/home');
    const rows = block(page).getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toContainText(t.overdue);
    await expect(rows.first().getByRole('link')).toHaveAttribute(
      'href',
      /^\/candidates\/11111111-0000-4000-8000-000000000001\?app=/,
    );
    await expect(
      block(page).getByRole('heading', { name: 'Мої задачі (4)' }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('«Показати ще» opens ten more rows in place without a request [UI-01]', async ({
    page,
  }) => {
    await installFixedClock(page);
    const many = Array.from({ length: 6 }, (_, index) => ({
      ...base(index + 1),
      kind: 'START_SCREENING' as const,
    }));
    let requests = 0;
    await page.route(TASKS_URL, (route) => {
      requests += 1;
      return route.fulfill({ json: served(many) });
    });
    await page.goto('/home');
    await expect(block(page).getByRole('listitem')).toHaveCount(5);
    await waitForHydration(page);
    const before = requests;
    await block(page).getByRole('button', { name: t.showMore }).click();
    await expect(block(page).getByRole('listitem')).toHaveCount(6);
    expect(requests).toBe(before);
  });

  test('a failing load shows an error inside the block only, and the retry reloads it [UI-01]', async ({
    page,
  }) => {
    await installFixedClock(page);
    let failing = true;
    await page.route(TASKS_URL, (route) =>
      failing
        ? route.fulfill({ status: 500, json: { code: 'INTERNAL' } })
        : route.fulfill({ json: served(LEAD) }),
    );
    await page.goto('/home');
    await expect(page.getByText(t.failedTitle)).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole('list', { name: messages.dashboard.kpiLabel }),
    ).toHaveCount(0);
    await waitForHydration(page);
    failing = false;
    await page.getByRole('button', { name: messages.common.retry }).click();
    await expect(block(page).getByRole('listitem')).toHaveCount(4);
  });
});

test.describe('team lead at the interview', () => {
  as('vasyl.tl@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('screens: interview tasks with the phone buttons [UI-01, PIPE-08]', async ({
    page,
  }, testInfo) => {
    await capture(
      page,
      testInfo,
      'team-lead',
      'interview-tasks',
      LEAD_INTERVIEW,
      '345',
    );
  });
});

test.describe('recruiter', () => {
  as('recruiter1.gambling@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('screens: start screening and hand over, with the missing Meet link chip [UI-01, D196]', async ({
    page,
  }, testInfo) => {
    await capture(page, testInfo, 'recruiter', 'with-tasks', RECRUITER);
  });

  test('screens: the next Team Lead waits to be chosen [ROUTE-08]', async ({
    page,
  }, testInfo) => {
    await capture(
      page,
      testInfo,
      'recruiter',
      'pick-task',
      [{ ...base(4), kind: 'CHOOSE_NEXT_TL' }, ...RECRUITER],
      '361',
    );
  });

  test('screens: interview tasks [UI-01, RESCH-04]', async ({
    page,
  }, testInfo) => {
    await capture(
      page,
      testInfo,
      'recruiter',
      'interview-tasks',
      RECRUITER_INTERVIEW,
      '346',
    );
  });
});

test.describe('head recruiter', () => {
  as('head.recruiter.gambling@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('screens: nothing waits [UI-01]', async ({ page }, testInfo) => {
    await capture(page, testInfo, 'head-recruiter', 'empty', []);
  });

  test('screens: a Team Lead who did not answer [UI-01, PIPE-09]', async ({
    page,
  }, testInfo) => {
    await capture(page, testInfo, 'head-recruiter', 'with-tasks', SILENT);
  });
});

test.describe('admin', () => {
  as('admin@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('screens: silent Team Leads across verticals [UI-01]', async ({
    page,
  }, testInfo) => {
    test.skip(viewportOf(testInfo) === 'mobile', 'desktop capture only');
    await capture(page, testInfo, 'admin', 'with-tasks', SILENT);
  });
});

const QUEUE_URL = '**/api/v1/polygraph/queue*';
const d = messages.dashboard.polygraph;
const queueBlock = (page: Page) =>
  page.getByRole('region', { name: d.title, exact: true });

const queueRow = (
  n: number,
  state: PolygraphQueueItem['state'],
  scheduledAt: string | null,
  hrName: string | null,
): PolygraphQueueItem => ({
  applicationId: base(n).applicationId,
  candidateId: base(n).candidateId,
  candidateName: base(n).candidateName,
  vacancyNumber: 'V-0012',
  vacancyTitle: base(n).vacancyTitle,
  state,
  scheduledAt,
  hrName,
});

const HR_QUEUE = [
  queueRow(1, 'AWAITING_RESULT', '2026-11-13T09:00:00.000Z', 'Ірина Коваль'),
  queueRow(2, 'NEEDS_NEW_TIME', '2026-11-14T12:00:00.000Z', 'Ірина Коваль'),
  queueRow(3, 'RETURNED', '2026-11-15T08:30:00.000Z', 'Ірина Коваль'),
  queueRow(4, 'SCHEDULED', '2030-01-14T09:00:00.000Z', 'Ірина Коваль'),
  queueRow(5, 'ASSIGNED', null, 'Ірина Коваль'),
  queueRow(6, 'UNASSIGNED', null, null),
];
const HEAD_QUEUE = [
  queueRow(6, 'UNASSIGNED', null, null),
  queueRow(1, 'AWAITING_REVIEW', '2026-11-13T09:00:00.000Z', 'Ірина Коваль'),
];
const HR_TASKS: TaskItem[] = [
  { ...base(1), kind: 'POLYGRAPH_UPLOAD' },
  { ...base(2), kind: 'POLYGRAPH_RESCHEDULE' },
  { ...base(5), kind: 'POLYGRAPH_SCHEDULE' },
];
const HEAD_TASKS: TaskItem[] = [
  { ...base(6), kind: 'POLYGRAPH_ASSIGN' },
  { ...base(1), kind: 'POLYGRAPH_REVIEW' },
  { ...base(2), kind: 'POLYGRAPH_AFTER_FAIL' },
];

async function captureQueue(
  page: Page,
  testInfo: TestInfo,
  role: string,
  state: string,
  tasks: TaskItem[],
  queue: PolygraphQueue,
) {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(TASKS_URL, (route) =>
    route.fulfill({ json: served(tasks) }),
  );
  await page.route(QUEUE_URL, (route) => route.fulfill({ json: queue }));
  await forEachTheme(page, async (theme) => {
    await page.goto('/home');
    if (queue.items.length === 0)
      await expect(
        queueBlock(page).getByText(
          queue.emptyReason === 'NOTHING_TO_REVIEW'
            ? d.emptyReview
            : d.emptyAssigned,
        ),
      ).toBeVisible();
    else
      await expect(queueBlock(page).getByRole('listitem')).toHaveCount(
        queue.items.length,
      );
    await checkAccessibility(page, testInfo);
    await captureScreen(
      page,
      testInfo,
      shot(testInfo, role, state, theme, '416'),
      'phase-3',
    );
  });
}

const page1 = (
  items: PolygraphQueueItem[],
  emptyReason: PolygraphQueue['emptyReason'] = null,
): PolygraphQueue => ({ items, nextCursor: null, emptyReason });

test.describe('head hr offers', () => {
  as('head.hr@demo');
  test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('an offer task names the step, has no buttons and opens the card [UI-01, D276]', async ({
    page,
  }) => {
    await installFixedClock(page);
    await page.route(TASKS_URL, (route) =>
      route.fulfill({
        json: served([{ ...base(1), kind: 'OFFER_ANSWER' }]),
      }),
    );
    await page.goto('/home');
    const row = block(page).getByRole('listitem');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(t.kind.OFFER_ANSWER);
    await expect(row.getByRole('button')).toHaveCount(0);
    await expect(row.getByRole('link')).toHaveAttribute(
      'href',
      `/candidates/${base(1).candidateId}?app=${base(1).applicationId}#offer`,
    );
    await checkAccessibility(page, test.info());
  });
});

for (const { user, role, tasks, queue, empty, state } of [
  {
    user: 'hr@demo' as const,
    role: 'hr',
    tasks: HR_TASKS,
    queue: page1(HR_QUEUE),
    empty: page1([], 'NONE_ASSIGNED'),
    state: 'queue-empty',
  },
  {
    user: 'head.hr@demo' as const,
    role: 'head-hr',
    tasks: HEAD_TASKS,
    queue: page1(HEAD_QUEUE),
    empty: page1([], 'NOTHING_TO_REVIEW'),
    state: 'nothing-to-review',
  },
])
  test.describe(`${role} home`, () => {
    as(user);
    test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

    test('lands on «Головна» with «Поліграф» and «Мої задачі», and a queue row opens the card [UI-01, D88, D252]', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/home$/);
      await expect(
        page.getByRole('heading', {
          level: 2,
          name: new RegExp(`^${t.title}`),
        }),
      ).toBeVisible();
      await queueBlock(page).getByRole('link').first().click();
      await expect(page).toHaveURL(/\/candidates\/[0-9a-f-]{36}\?app=/);
    });

    test('screens: the queue and the tasks [UI-01, SHOT-01]', async ({
      page,
    }, testInfo) => {
      await captureQueue(page, testInfo, role, 'with-tasks', tasks, queue);
    });

    test('screens: an empty queue [UI-01, D256, SHOT-01]', async ({
      page,
    }, testInfo) => {
      await captureQueue(page, testInfo, role, state, [], empty);
    });
  });

test.describe('roles without the queue', () => {
  as('recruiter1.gambling@demo');

  test('a recruiter has no «Поліграф» block and the queue API is forbidden [UI-01]', async ({
    page,
  }) => {
    await page.goto('/home');
    await expect(
      page.getByRole('heading', { level: 1, name: messages.dashboard.title }),
    ).toBeVisible();
    await expect(queueBlock(page)).toHaveCount(0);
    expect((await page.request.get('/api/v1/polygraph/queue')).status()).toBe(
      403,
    );
  });
});

test.describe('finance', () => {
  as('finance@demo');

  test('the tasks and queue APIs are not found [UI-01]', async ({ page }) => {
    for (const path of ['/api/v1/me/tasks', '/api/v1/polygraph/queue'])
      expect((await page.request.get(path)).status()).toBe(404);
  });
});
