import { applicationTasks } from '../support/application-tasks';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { kyivDate } from '../../lib/kyiv-date';
import { applicationBonusSchema } from '../../lib/schemas/bonus-parts';
import type { TaskItem } from '../../lib/schemas/tasks';
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  installFixedClock,
  viewportOf,
} from './screens';
import {
  cleanupProbation,
  closeAsAdmin,
  mockProbation,
  placeOnProbation,
  probationPanel,
  probationViewFor,
  type Shown,
  type Viewer,
} from './support/probation';
import {
  advance,
  candidateName,
  capture,
  dialogOf,
  openCard,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const OWNER = 'recruiter1.gambling@demo';
const copy = messages.applications.probation;
const card = messages.candidates.card;

const RUNNING: Shown = {
  status: 'ACTIVE',
  startDate: '2026-10-01',
  days: 60,
  plannedEndDate: '2026-11-29',
};
const EARLY: Shown = {
  status: 'ACTIVE',
  startDate: '2026-11-03',
  days: 30,
  plannedEndDate: '2026-12-02',
};
const LAST_DAY: Shown = {
  status: 'ACTIVE',
  startDate: '2026-10-18',
  days: 30,
  plannedEndDate: '2026-11-16',
};
const OVERDUE: Shown = {
  status: 'ACTIVE',
  startDate: '2026-10-01',
  days: 30,
  plannedEndDate: '2026-10-30',
};
const PASSED: Shown = {
  status: 'PASSED',
  startDate: '2026-10-01',
  days: 46,
  plannedEndDate: '2026-11-15',
  actualEndDate: '2026-11-15',
};
const FAILED: Shown = { ...PASSED, status: 'FAILED' };

const dayOf = (day: number, length: number) =>
  card.probation
    .replace('{day}', String(day))
    .replace('{length}', String(length));

const SHOWN = {
  running: RUNNING,
  early: EARLY,
  lastDay: LAST_DAY,
  overdue: OVERDUE,
  passed: PASSED,
  failed: FAILED,
};
type Kind = keyof typeof SHOWN;
const seeded = new Map<Kind, Seeded>();
const messageErrors: string[] = [];

const stepperProbation = (page: Page) =>
  page.locator('li[data-stage="PROBATION"]').filter({ visible: true });

test.beforeEach(({ page }) => {
  test.setTimeout(600_000);
  page.on('console', (message) => {
    if (/MISSING_MESSAGE|IntlError/.test(message.text()))
      messageErrors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const item of seeded.values()) await cleanupProbation(item);
  seeded.clear();
  expect(messageErrors.splice(0)).toEqual([]);
});

async function seed(info: TestInfo, kind: Kind, label: string) {
  const item = await seedApplication(OWNER, candidateName(info, label));
  seeded.set(kind, item);
  await advance(OWNER, item.applicationId, 'SUBMITTED_TO_TL');
  const { startDate, days } = SHOWN[kind];
  await placeOnProbation(item.applicationId, { date: startDate }, days);
  if (kind === 'passed' || kind === 'failed')
    await closeAsAdmin(item.applicationId, kind === 'passed' ? 'pass' : 'fail');
}

async function freeze(page: Page) {
  await installFixedClock(page, [], { wallClock: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function shoot(
  page: Page,
  info: TestInfo,
  series: string,
  role: Viewer,
  state: string,
  kind: Kind,
  headline: string,
  open?: { action: string; fill?: () => Promise<void> },
) {
  const target = seeded.get(kind)!;
  const today = kyivDate(new Date());
  const fixedDay = kyivDate(new Date(FIXED_CLOCK_ISO));
  await page.route(
    `**/api/v1/applications/${target.applicationId}/bonus`,
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      const bonus = applicationBonusSchema.parse(await response.json());
      await route.fulfill({
        response,
        json: {
          ...bonus,
          parts: bonus.parts.map((part) => ({
            ...part,
            earnedOn: part.earnedOn === today ? fixedDay : part.earnedOn,
          })),
        },
      });
    },
  );
  await mockProbation(
    page,
    target.applicationId,
    probationViewFor(role, SHOWN[kind]),
  );
  await capture(
    page,
    info,
    role,
    state,
    target,
    async () => {
      await expect(probationPanel(page).getByRole('status').first()).toHaveText(
        headline,
      );
      if (kind !== 'passed' && kind !== 'failed')
        await expect(stepperProbation(page)).toContainText(headline);
      if (open) {
        await probationPanel(page)
          .getByRole('button', { name: open.action, exact: true })
          .click();
        await expect(
          page.getByRole('dialog', { name: open.action }),
        ).toBeVisible();
        await open.fill?.();
      }
      await checkAccessibility(page, info);
    },
    undefined,
    series,
  );
}

test.describe('Head HR probation captures [PROB-03, PROB-04, PROB-07, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('captures the card states', async ({ page }, info) => {
    await seed(info, 'running', 'картка випробування');
    await seed(info, 'early', 'картка з винятком');
    await seed(info, 'lastDay', 'картка останній день');
    await seed(info, 'overdue', 'картка термін минув');
    await seed(info, 'passed', 'картка пройдено');
    await seed(info, 'failed', 'картка не пройдено');
    await freeze(page);
    const role = 'head-hr';
    await shoot(
      page,
      info,
      '451',
      role,
      'probation-running',
      'running',
      dayOf(47, 60),
    );
    await shoot(
      page,
      info,
      '455',
      role,
      'probation-override',
      'early',
      dayOf(14, 30),
    );
    await shoot(
      page,
      info,
      '456',
      role,
      'probation-last-day',
      'lastDay',
      dayOf(30, 30),
    );
    await shoot(
      page,
      info,
      '457',
      role,
      'probation-overdue',
      'overdue',
      copy.overdue,
    );
    await shoot(
      page,
      info,
      '459',
      role,
      'probation-passed',
      'passed',
      copy.states.passed,
    );
    await shoot(
      page,
      info,
      '461',
      role,
      'probation-failed',
      'failed',
      copy.states.failed,
    );
  });

  test('captures the fail dialog', async ({ page }, info) => {
    await seed(info, 'running', 'вікно непроходження');
    await freeze(page);
    await shoot(
      page,
      info,
      '464',
      'head-hr',
      'probation-fail-dialog',
      'running',
      dayOf(47, 60),
      {
        action: copy.actions.fail,
        fill: () =>
          dialogOf(page)
            .getByRole('radio', { name: 'Порушення дисципліни' })
            .click(),
      },
    );
  });

  test('captures the pass dialog', async ({ page }, info) => {
    await seed(info, 'running', 'вікно проходження');
    await freeze(page);
    await shoot(
      page,
      info,
      '463',
      'head-hr',
      'probation-pass-dialog',
      'running',
      dayOf(47, 60),
      {
        action: copy.actions.passEarly,
      },
    );
  });
});

test.describe('Admin probation captures [PROB-04, PROB-05, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('captures the card states and the admin dialogs', async ({
    page,
  }, info) => {
    await seed(info, 'running', 'адмін випробування');
    await seed(info, 'overdue', 'адмін термін минув');
    await seed(info, 'passed', 'адмін пройдено');
    await seed(info, 'failed', 'адмін не пройдено');
    await freeze(page);
    const role = 'admin';
    await shoot(
      page,
      info,
      '453',
      role,
      'probation-running',
      'running',
      dayOf(47, 60),
    );
    await shoot(
      page,
      info,
      '458',
      role,
      'probation-overdue',
      'overdue',
      copy.overdue,
    );
    await shoot(
      page,
      info,
      '460',
      role,
      'probation-passed',
      'passed',
      copy.states.passed,
    );
    await shoot(
      page,
      info,
      '462',
      role,
      'probation-failed',
      'failed',
      copy.states.failed,
    );
    await shoot(
      page,
      info,
      '465',
      role,
      'probation-correction-dialog',
      'running',
      dayOf(47, 60),
      {
        action: copy.actions.correct,
        fill: async () => {
          const dialog = dialogOf(page);
          await dialog.getByLabel(copy.fields.start).fill('2026-09-28');
          await dialog.getByRole('textbox').last().fill('Вийшов раніше');
        },
      },
    );
    await shoot(
      page,
      info,
      '466',
      role,
      'probation-undo-dialog',
      'passed',
      copy.states.passed,
      {
        action: copy.actions.undo,
        fill: () =>
          dialogOf(page).getByRole('textbox').fill('Помилково завершено'),
      },
    );
  });
});

test.describe('Team Lead probation captures [PROB-03, PROB-07, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('captures the card before day 31', async ({ page }, info) => {
    await seed(info, 'early', 'тімлід випробування');
    await freeze(page);
    await shoot(
      page,
      info,
      '454',
      'team-lead',
      'probation-early',
      'early',
      dayOf(14, 30),
    );
  });

  test('shows the overdue stage bar without missing texts', async ({
    page,
  }, info) => {
    await seed(info, 'overdue', 'тімлід прострочення');
    await freeze(page);
    await openCard(
      page,
      seeded.get('overdue')!,
      candidateName(info, 'тімлід прострочення'),
    );
    await expect(stepperProbation(page)).toContainText(copy.overdue);
  });
});

test.describe('Recruiter probation captures [PROB-07, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(OWNER) });

  test('captures the read only card', async ({ page }, info) => {
    await seed(info, 'running', 'рекрутер випробування');
    await freeze(page);
    await shoot(
      page,
      info,
      '452',
      'recruiter',
      'probation-running',
      'running',
      dayOf(47, 60),
    );
    await expect(probationPanel(page).getByRole('button')).toHaveCount(0);
  });

  test('shows the overdue stage bar without missing texts', async ({
    page,
  }, info) => {
    await seed(info, 'overdue', 'рекрутер прострочення');
    await freeze(page);
    await openCard(
      page,
      seeded.get('overdue')!,
      candidateName(info, 'рекрутер прострочення'),
    );
    await expect(stepperProbation(page)).toContainText(copy.overdue);
  });
});

const uuid = (value: number) =>
  `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const CHIPS = [
  ['Ярина Олійник', 47, 13, 'RUNNING'],
  ['Богдан Савченко', 60, 0, 'LAST_DAY'],
  ['Назар Романюк', 72, 0, 'OVERDUE'],
] as const;

const boardCard = (
  index: number,
  [fullName, day, daysLeft, phase]: (typeof CHIPS)[number],
) => ({
  id: uuid(index),
  version: 1,
  stage: 'PROBATION',
  candidate: { id: uuid(index + 500), fullName, initials: 'КК' },
  vacancy: { id: uuid(900), number: '42', title: 'Медіабаєр — Facebook' },
  owner: { id: uuid(901), fullName: 'Катерина Ярошенко' },
  stageEnteredAt: '2026-11-13T09:00:00.000Z',
  tlDecision: null,
  isOwner: false,
  teamLeadName: 'Василь Прохоренко',
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: null,
  blocked: [],
  actions: [],
  probation: { day, length: 60, daysLeft, phase },
});

test.describe('Head HR board chips [PROB-07, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('captures the probation chips', async ({ page }, info) => {
    await freeze(page);
    const columns = [
      'NEW',
      'IN_WORK',
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
      'PROBATION',
    ].map((stage) => {
      const items =
        stage === 'PROBATION'
          ? CHIPS.map((chip, index) => boardCard(60 + index, chip))
          : [];
      return {
        stage,
        count: items.length,
        countCapped: false,
        items,
        nextCursor: null,
      };
    });
    await page.route('**/api/v1/applications/board?**', (route) =>
      route.fulfill({ json: { columns } }),
    );
    const column = page.locator('[data-board-column="PROBATION"]');
    await forEachTheme(page, async (theme) => {
      await openHydrated(page, '/candidates/board?stage=PROBATION');
      await expect(column.locator('[data-board-probation]')).toHaveCount(3);
      await expectNoWallClock(page);
      await column.scrollIntoViewIfNeeded();
      await checkAccessibility(page, info);
      await captureScreen(
        page,
        info,
        `467-head-hr-board-probation-chips-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
    });
  });
});

const task = (n: number, candidateName: string) => ({
  applicationId: uuid(n),
  candidateId: uuid(n + 500),
  candidateName,
  vacancyId: uuid(900),
  vacancyTitle: 'Медіабаєр — Facebook',
  source: 'SYSTEM' as const,
});

async function captureTasks(
  page: Page,
  info: TestInfo,
  series: string,
  role: string,
  items: TaskItem[],
) {
  await installFixedClock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/me/tasks', (route) =>
    route.fulfill({ json: { items, total: items.length } }),
  );
  await page.route('**/api/v1/polygraph/queue*', (route) =>
    route.fulfill({
      json: { items: [], nextCursor: null, emptyReason: null },
    }),
  );
  await forEachTheme(page, async (theme) => {
    await page.goto('/home');
    for (const item of applicationTasks(items))
      await expect(
        page.getByRole('link').filter({ hasText: item.candidateName! }),
      ).toBeVisible();
    await expectNoWallClock(page);
    await checkAccessibility(page, info);
    await captureScreen(
      page,
      info,
      `${series}-${role}-home-tasks-probation-${viewportOf(info)}-${theme}.png`,
      'phase-3',
    );
  });
}

test.describe('Team Lead probation tasks [PROB-06, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('vasyl.tl@demo') });

  test('captures the ending and overdue rows', async ({ page }, info) => {
    await captureTasks(page, info, '468', 'team-lead', [
      {
        ...task(1, 'Катерина Бойко'),
        kind: 'PROBATION_OVERDUE',
        at: '2026-11-09T22:00:00.000Z',
        overdue: true,
      },
      {
        ...task(2, 'Олександр Гнатюк'),
        kind: 'PROBATION_ENDING',
        at: '2026-11-15T22:00:00.000Z',
        daysLeft: 0,
      },
      {
        ...task(3, 'Марія Савченко'),
        kind: 'PROBATION_ENDING',
        at: '2026-11-20T22:00:00.000Z',
        daysLeft: 5,
      },
    ]);
  });
});

test.describe('HR first day tasks [PROB-01, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('captures the first day rows', async ({ page }, info) => {
    await captureTasks(page, info, '469', 'hr', [
      {
        ...task(4, 'Андрій Литвиненко'),
        kind: 'PROBATION_FIRST_DAY',
        at: '2026-11-09T22:00:00.000Z',
        overdue: true,
      },
      {
        ...task(5, 'Ірина Мороз'),
        kind: 'PROBATION_FIRST_DAY',
        at: '2026-11-15T22:00:00.000Z',
        overdue: false,
      },
    ]);
  });
});
