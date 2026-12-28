import { expect, test, type Page, type TestInfo } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  captureScreen,
  expectNoWallClock,
  forEachTheme,
  viewportOf,
} from './screens';
import { withOwner } from '../support/vacancy-request-db';
import {
  addPolygraphAttempt,
  advance,
  bumpVersion,
  candidateName,
  cleanup,
  copy,
  dialogOf,
  placeLate,
  seedApplication,
  toast,
  VACANCY,
  type Seeded,
} from './support/pipeline';
import { ensureTemplate } from './support/offer';
import {
  acceptOffer,
  cleanupProbation,
  reopenFilledVacancy,
  retireTemplate,
} from './support/probation';
import { REALTIME_SESSION_PATH } from './support/realtime';
import { freezeGalleryClock } from './support/vacancy-gallery';

const board = messages.candidates.board;
const stages = messages.candidates.stages;
const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const VASYL = 'vasyl.tl@demo';
const BOARD = `/candidates/board?vacancy=${VACANCY}`;
const BOARD_API = '**/api/v1/applications/board?**';

const seeded: Seeded[] = [];
test.beforeEach(() => {
  test.setTimeout(240_000);
});
test.afterEach(async () => {
  for (const item of seeded.splice(0)) await cleanup(item);
});

async function seed(info: TestInfo, label: string) {
  const name = candidateName(info, label);
  const item = await seedApplication(RECRUITER, name);
  seeded.push(item);
  return { ...item, name };
}

const cardOf = (page: Page, item: Seeded) =>
  page.locator(`[data-board-card="${item.applicationId}"]`);
const columnOf = (page: Page, stage: keyof typeof stages) =>
  page.locator(`[data-board-column="${stage}"]`);
const linkOf = (page: Page, item: Seeded) =>
  cardOf(page, item).locator('[data-board-link]');
const moreOf = (page: Page, item: Seeded) =>
  cardOf(page, item)
    .locator('[data-card-more] button')
    .filter({ visible: true });
const desktopOnly = (info: TestInfo) =>
  test.skip(viewportOf(info) !== 'desktop', 'drag needs a fine pointer');
const mobileOnly = (info: TestInfo) =>
  test.skip(viewportOf(info) !== 'mobile', 'mobile layout');

async function openBoard(page: Page, path = BOARD) {
  await openHydrated(page, path);
  await expect(
    page.locator('[data-board-column="NEW"]').first(),
  ).toBeAttached();
}

const reveal = (page: Page, item: Seeded) =>
  expect(() =>
    cardOf(page, item).scrollIntoViewIfNeeded({ timeout: 2_000 }),
  ).toPass({ timeout: 15_000 });

async function chooseMenu(page: Page, item: Seeded, name: string) {
  await moreOf(page, item).click();
  await page
    .getByRole('menuitem', { name, exact: true })
    .or(page.getByRole('dialog').getByRole('button', { name, exact: true }))
    .click();
}

async function armDrag(page: Page, item: Seeded) {
  await linkOf(page, item).hover();
  await expect(linkOf(page, item)).toHaveAttribute(
    'aria-roledescription',
    /.+/,
  );
}

async function hopRight(page: Page) {
  const live = page.locator('[id^="DndLiveRegion"]');
  await expect(live).toContainText(board.dnd.pickup.split(' ')[0]!);
  await expect(async () => {
    if (!(await live.textContent())?.includes(copy.actions.start))
      await page.keyboard.press('ArrowRight');
    await expect(live).toContainText(copy.actions.start, { timeout: 1_000 });
  }).toPass();
}

async function dragOver(page: Page, item: Seeded, stage: keyof typeof stages) {
  const from = (await linkOf(page, item).boundingBox())!;
  const to = (await columnOf(page, stage).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 18, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 12, {
    steps: 12,
  });
}

async function shot(
  page: Page,
  info: TestInfo,
  role: string,
  state: string,
  prepare: () => Promise<void>,
  keepFocus = false,
) {
  await forEachTheme(page, async (theme) => {
    await prepare();
    await expectNoWallClock(page);
    await captureScreen(
      page,
      info,
      `312-${role}-board-${state}-${viewportOf(info)}-${theme}.png`,
      'phase-3',
      { deviceViewport: true, keepFocus },
    );
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
}

test.describe('recruiter board [D138, UI-01, UI-05, UI-07]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('shows seven columns, links a card to the candidate and moves it from the menu', async ({
    page,
  }, info) => {
    const item = await seed(info, 'меню дошки');
    const cardRequests: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (/^\/candidates\/[0-9a-f-]{36}$/.test(pathname))
        cardRequests.push(pathname);
    });
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page);
    await expect(page.locator('[data-board-column]')).toHaveCount(7);
    await expect(cardOf(page, item)).toBeAttached();
    await page.waitForLoadState('networkidle');
    expect(cardRequests).toEqual([]);
    if (viewportOf(info) === 'mobile')
      await expect(columnOf(page, 'IN_WORK')).toBeHidden();
    await expect(linkOf(page, item)).toHaveAttribute(
      'href',
      `/candidates/${item.candidateId}?app=${item.applicationId}`,
    );
    await checkAccessibility(page, info);

    await chooseMenu(page, item, stages.IN_WORK);
    const dialog = dialogOf(page);
    await expect(
      dialog.getByRole('heading', { name: copy.start.title }),
    ).toBeVisible();
    await checkAccessibility(page, info);
    await dialog
      .getByRole('button', { name: messages.common.cancel, exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(linkOf(page, item)).toBeFocused();
    await expect(
      columnOf(page, 'NEW').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);

    await chooseMenu(page, item, stages.IN_WORK);
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(toast(page, copy.start.done)).toBeVisible();
    await expect(
      columnOf(page, 'IN_WORK').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);
  });

  test('opens the card from the keyboard and the menu with M', async ({
    page,
  }, info) => {
    desktopOnly(info);
    const item = await seed(info, 'клавіатура дошки');
    await openBoard(page);
    await linkOf(page, item).focus();
    await page.keyboard.press('m');
    await expect(
      page.getByRole('menuitem', { name: stages.IN_WORK, exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await linkOf(page, item).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      `/candidates/${item.candidateId}?app=${item.applicationId}`,
    );
  });

  test('drags with the mouse from the first press, refuses a forbidden column and never navigates', async ({
    page,
  }, info) => {
    desktopOnly(info);
    const item = await seed(info, 'миша дошки');
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page);
    await armDrag(page, item);

    await dragOver(page, item, 'SUBMITTED_TO_TL');
    await expect(columnOf(page, 'SUBMITTED_TO_TL')).toHaveAttribute(
      'data-drop',
      'forbidden',
    );
    await expect(
      columnOf(page, 'SUBMITTED_TO_TL').getByText(board.drop.notAdjacent),
    ).toBeVisible();
    await page.mouse.up();
    await expect(dialogOf(page)).toHaveCount(0);

    await dragOver(page, item, 'NEW');
    await page.mouse.up();
    await expect(page).toHaveURL(BOARD);
    await expect(dialogOf(page)).toHaveCount(0);

    const origin = (await linkOf(page, item).boundingBox())!;
    await dragOver(page, item, 'IN_WORK');
    await page.keyboard.press('Escape');
    await expect(cardOf(page, item)).not.toHaveAttribute('data-dragging');
    await page.mouse.move(origin.x + 20, origin.y + 8);
    await page.evaluate(
      () => new Promise((resolve) => setTimeout(resolve, 200)),
    );
    await page.mouse.up();
    await expect(page).toHaveURL(BOARD);
    await expect(dialogOf(page)).toHaveCount(0);

    const mine = page.getByRole('checkbox', { name: board.mine });
    await mine.click();
    await expect(page).toHaveURL(/[?&]mine=true/);
    await expect(cardOf(page, item)).toBeVisible();
    await armDrag(page, item);

    await dragOver(page, item, 'IN_WORK');
    await expect(columnOf(page, 'IN_WORK')).toHaveAttribute(
      'data-drop',
      'allowed',
    );
    await page.mouse.up();
    await expect(
      dialogOf(page).getByRole('heading', { name: copy.start.title }),
    ).toBeVisible();
    await expect(
      columnOf(page, 'IN_WORK').locator('[data-board-ghost]'),
    ).toHaveCount(1);
    await expect(page).toHaveURL(/\/candidates\/board\?.*mine=true/);
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(toast(page, copy.start.done)).toBeVisible();
  });

  test('picks a card up with Space, announces the columns and drops with Space', async ({
    page,
  }, info) => {
    desktopOnly(info);
    const item = await seed(info, 'пропуск дошки');
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page);
    await linkOf(page, item).focus();
    await expect(linkOf(page, item)).toHaveAttribute(
      'aria-roledescription',
      /.+/,
    );
    const live = page.locator('[id^="DndLiveRegion"]');

    await page.keyboard.press('Space');
    await expect(live).toContainText(item.name);
    await hopRight(page);
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);

    await page.keyboard.press('Space');
    await hopRight(page);
    await expect(columnOf(page, 'IN_WORK')).toHaveAttribute(
      'data-drop',
      'allowed',
    );
    await page.keyboard.press('Space');
    await expect(
      dialogOf(page).getByRole('heading', { name: copy.start.title }),
    ).toBeVisible();
    await checkAccessibility(page, info);
  });

  test('answers a lost race with the approved toast and refreshes the board', async ({
    page,
  }, info) => {
    const item = await seed(info, 'гонка дошки');
    await page.route(`**${REALTIME_SESSION_PATH}`, (route) => route.abort());
    await openBoard(page);
    await expect(moreOf(page, item)).toBeVisible();
    await bumpVersion(RECRUITER, item.applicationId);
    await chooseMenu(page, item, stages.IN_WORK);
    await expect(toast(page, board.staleToast)).toBeVisible();
    await expect(cardOf(page, item)).toHaveCount(0);
  });

  test('closes the dialog with the approved toast when the submit is stale', async ({
    page,
  }, info) => {
    const item = await seed(info, 'запізнення дошки');
    await page.route(`**${REALTIME_SESSION_PATH}`, (route) => route.abort());
    await openBoard(page);
    await chooseMenu(page, item, stages.IN_WORK);
    await expect(
      dialogOf(page).getByRole('button', { name: copy.start.confirm }),
    ).toBeVisible();
    await bumpVersion(RECRUITER, item.applicationId);
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(toast(page, board.staleToast)).toBeVisible();
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(cardOf(page, item)).toHaveCount(0);
  });

  test('keeps the filters in the URL', async ({ page }, info) => {
    const item = await seed(info, 'фільтр дошки');
    await openBoard(page, '/candidates/board');
    await expect(cardOf(page, item)).toBeAttached();
    if (viewportOf(info) === 'desktop') {
      await page.getByRole('checkbox', { name: board.mine }).click();
      await expect(page).toHaveURL(/[?&]mine=true/);
      await page.reload();
      await expect(
        page.getByRole('checkbox', { name: board.mine }),
      ).toBeChecked();
      await page
        .getByRole('button', {
          name: messages.candidates.list.resetFilters,
        })
        .click();
      await expect(page).not.toHaveURL(/mine=/);
      return;
    }
    await page
      .getByRole('button', { name: messages.candidates.list.filtersButton })
      .click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('checkbox', { name: board.mine }).click();
    await checkAccessibility(page, info);
    await sheet
      .getByRole('button', {
        name: messages.candidates.list.filtersSheet.apply,
      })
      .click();
    await expect(page).toHaveURL(/[?&]mine=true/);
  });

  test('switches one column at a time through the tabs on a phone', async ({
    page,
  }, info) => {
    mobileOnly(info);
    const item = await seed(info, 'вкладки дошки');
    await openBoard(page);
    await expect(columnOf(page, 'IN_WORK')).toBeHidden();
    await page
      .getByRole('tab', { name: new RegExp(`^${stages.IN_WORK}`) })
      .click();
    await expect(page).toHaveURL(/[?&]stage=IN_WORK/);
    await expect(columnOf(page, 'IN_WORK')).toBeVisible();
    await expect(columnOf(page, 'NEW')).toBeHidden();
    await expect(cardOf(page, item)).toBeHidden();
  });

  test('shows the column of a moved card on a phone and focuses it', async ({
    page,
  }, info) => {
    mobileOnly(info);
    const item = await seed(info, 'фокус дошки');
    await openBoard(page);
    await chooseMenu(page, item, stages.IN_WORK);
    await dialogOf(page)
      .getByRole('button', { name: copy.start.confirm })
      .click();
    await expect(toast(page, copy.start.done)).toBeVisible();
    await expect(columnOf(page, 'IN_WORK')).toBeVisible();
    await expect(page).toHaveURL(/[?&]stage=IN_WORK/);
    await expect(linkOf(page, item)).toBeFocused();
  });

  test('leaves no name behind when access is withdrawn', async ({
    page,
  }, info) => {
    test.skip(viewportOf(info) !== 'desktop', 'refresh is a desktop button');
    const item = await seed(info, 'доступ дошки');
    await page.route(`**${REALTIME_SESSION_PATH}`, (route) => route.abort());
    await openBoard(page);
    await expect(cardOf(page, item)).toBeVisible();
    await page.route(BOARD_API, (route) =>
      route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
    );
    await page.getByRole('button', { name: board.refresh }).click();
    await expect(
      page.getByRole('heading', { name: messages.errors.notFoundTitle }),
    ).toBeVisible();
    await expect(page.locator('[data-board-card]')).toHaveCount(0);
    await expect(page.getByText(item.name)).toHaveCount(0);
  });

  test('captures the drag states and the phone menu', async ({
    page,
  }, info) => {
    const item = await seed(info, 'знімки дошки');
    await freezeGalleryClock(page, { wallClock: true });
    const reopen = () => openBoard(page);
    if (viewportOf(info) === 'mobile') {
      await shot(page, info, 'recruiter', 'move-sheet', async () => {
        await reopen();
        await moreOf(page, item).click();
        await expect(page.getByRole('dialog')).toBeVisible();
      });
      return;
    }
    await shot(
      page,
      info,
      'recruiter',
      'drag-allowed',
      async () => {
        await reopen();
        await armDrag(page, item);
        await dragOver(page, item, 'IN_WORK');
      },
      true,
    );
    await shot(
      page,
      info,
      'recruiter',
      'drag-forbidden',
      async () => {
        await reopen();
        await armDrag(page, item);
        await dragOver(page, item, 'SUBMITTED_TO_TL');
      },
      true,
    );
    await shot(page, info, 'recruiter', 'drop-dialog', async () => {
      await reopen();
      await armDrag(page, item);
      await dragOver(page, item, 'IN_WORK');
      await page.mouse.up();
      await expect(
        dialogOf(page).getByRole('button', { name: copy.start.confirm }),
      ).toBeVisible();
    });
    await shot(
      page,
      info,
      'recruiter',
      'keyboard-pickup',
      async () => {
        await reopen();
        await linkOf(page, item).focus();
        await expect(linkOf(page, item)).toHaveAttribute(
          'aria-roledescription',
          /.+/,
        );
        await page.keyboard.press('Space');
        await hopRight(page);
        await expect(columnOf(page, 'IN_WORK')).toHaveAttribute(
          'data-drop',
          'allowed',
        );
      },
      true,
    );
  });
});

test.describe('Team Lead board', () => {
  test.use({ storageState: sessionFile(VASYL) });

  test('gets five columns and two decisions, without menu or drag', async ({
    page,
  }, info) => {
    const item = await seed(info, 'тімлід дошки');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, `${BOARD}&stage=SUBMITTED_TO_TL`);
    await expect(page.locator('[data-board-column]')).toHaveCount(5);
    await expect(columnOf(page, 'NEW')).toHaveCount(0);
    const card = cardOf(page, item);
    await expect(card).toBeVisible();
    await expect(moreOf(page, item)).toHaveCount(0);
    await linkOf(page, item).hover();
    await linkOf(page, item).focus();
    await expect(linkOf(page, item)).not.toHaveAttribute(
      'aria-roledescription',
      /.+/,
    );
    await checkAccessibility(page, info);
    await shot(page, info, 'tl', 'decisions', async () => {
      await openHydrated(page, `${BOARD}&stage=SUBMITTED_TO_TL`);
      await expect(cardOf(page, item)).toBeVisible();
    });

    await card
      .getByRole('button', { name: copy.actions.accept, exact: true })
      .click();
    await dialogOf(page)
      .getByRole('button', { name: copy.accept.confirm })
      .click();
    await expect(toast(page, copy.accept.done)).toBeVisible();
    await expect(card).toContainText(copy.status.accepted);
    await expect(
      card.getByRole('button', { name: copy.actions.accept, exact: true }),
    ).toHaveCount(0);
  });
});

test.describe('Head Recruiter board', () => {
  test.use({ storageState: sessionFile(HEAD) });

  test('keeps the move menu and names the Team Lead', async ({
    page,
  }, info) => {
    const item = await seed(info, 'керівник дошки');
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page);
    await expect(moreOf(page, item)).toBeVisible();
    await expect(linkOf(page, item)).toBeVisible();
    await checkAccessibility(page, info);
    await shot(page, info, 'head', 'cards', async () => {
      await openBoard(page);
      await expect(cardOf(page, item)).toBeVisible();
    });
  });
});

test.describe('HR board', () => {
  test.use({ storageState: sessionFile('hr@demo') });

  test('is read only and starts at the polygraph column', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await openHydrated(page, '/candidates/board');
    await expect(page.locator('[data-board-column="NEW"]')).toHaveCount(0);
    await expect(page.locator('[data-card-more]')).toHaveCount(0);
    await checkAccessibility(page, info);
    await shot(page, info, 'hr', 'late-columns', async () => {
      await openHydrated(page, '/candidates/board');
    });
  });
});

test.describe('finance board', () => {
  test.use({ storageState: sessionFile('finance@demo') });

  test('is a real 404 for the page and the API', async ({ page }, info) => {
    const response = await page.goto('/candidates/board');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: messages.errors.notFoundTitle,
      }),
    ).toBeVisible();
    const api = await page.request.get(
      `/api/v1/applications/board?verticalId=${VACANCY}`,
    );
    expect(api.status()).toBe(404);
    await shot(page, info, 'finance', 'not-found', async () => {
      await page.goto('/candidates/board');
    });
  });
});

const uuid = (value: number) =>
  `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const LONG_NAME =
  'Олександра-Маргарита Всеволодівна Крижанівська-Добровольська';
const mockCard = (
  index: number,
  stage: keyof typeof stages,
  fullName: string,
  extra: object = {},
) => ({
  id: uuid(index),
  version: 1,
  stage,
  candidate: { id: uuid(index + 500), fullName, initials: 'КК' },
  vacancy: {
    id: uuid(900),
    number: '42',
    title:
      'Медіабаєр — Facebook, нічна зміна, напрям «Європа та Латинська Америка»',
  },
  owner: { id: uuid(901), fullName: 'Катерина Ярошенко' },
  stageEnteredAt: '2026-11-04T09:00:00.000Z',
  tlDecision: null,
  isOwner: false,
  teamLeadName: 'Василь Прохоренко',
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: null,
  blocked: [],
  actions: [],
  ...extra,
});
const column = (
  stage: keyof typeof stages,
  items: ReturnType<typeof mockCard>[],
  count = items.length,
  nextCursor: string | null = null,
) => ({ stage, count, countCapped: count >= 1000, items, nextCursor });
const fullBoard = () => ({
  columns: [
    column(
      'NEW',
      [
        mockCard(1, 'NEW', LONG_NAME),
        mockCard(2, 'NEW', 'Ярема Підгірний'),
        mockCard(3, 'NEW', 'Устина Коцюбинська'),
      ],
      1000,
      'more',
    ),
    column(
      'IN_WORK',
      [
        mockCard(4, 'IN_WORK', 'Марко Теслюк', {
          screeningAt: '2026-11-18T12:30:00.000Z',
        }),
      ],
      37,
      'more',
    ),
    column('SUBMITTED_TO_TL', [
      mockCard(5, 'SUBMITTED_TO_TL', 'Юстина Околіта', {
        tlDecision: 'ACCEPTED',
      }),
    ]),
    column('TL_INTERVIEW', []),
    column('POLYGRAPH', []),
    column('OFFER', [mockCard(6, 'OFFER', 'Даринка Слюсаренко')]),
    column('PROBATION', []),
  ],
});
const emptyBoard = () => ({
  columns: fullBoard().columns.map(({ stage }) => column(stage, [])),
});

const CHIP_TIME = '2026-11-18T12:30:00.000Z';
const POLYGRAPH_CHIPS = [
  ['UNASSIGNED', null, messages.applications.polygraph.states.UNASSIGNED],
  ['SCHEDULED', CHIP_TIME, '18.11, 14:30'],
  [
    'NEEDS_NEW_TIME',
    CHIP_TIME,
    messages.applications.polygraph.states.NEEDS_NEW_TIME,
  ],
  [
    'AWAITING_REVIEW',
    CHIP_TIME,
    messages.applications.polygraph.boardAwaitingReview,
  ],
  ['RETURNED', CHIP_TIME, messages.applications.polygraph.states.RETURNED],
  [
    'AWAITING_RESULT',
    CHIP_TIME,
    messages.applications.polygraph.states.AWAITING_RESULT,
  ],
] as const;
const chipBoard = () => ({
  columns: emptyBoard().columns.map((item) =>
    item.stage === 'POLYGRAPH'
      ? column(
          'POLYGRAPH',
          POLYGRAPH_CHIPS.map(([state, scheduledAt], index) =>
            mockCard(
              20 + index,
              'POLYGRAPH',
              `Кандидат поліграфа ${index + 1}`,
              {
                polygraph: { state, scheduledAt },
              },
            ),
          ),
        )
      : item,
  ),
});

test.describe('board states', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  const serve = async (page: Page, body: () => object) => {
    await page.unroute(BOARD_API);
    await page.route(BOARD_API, (route) => route.fulfill({ json: body() }));
    await page.route('**/api/v1/applications/board/*?**', (route) => {
      const stage = new URL(route.request().url()).pathname
        .split('/')
        .at(-1) as keyof typeof stages;
      return route.fulfill({ json: column(stage, [], 0, 'more') });
    });
  };

  test('renders long names, empty columns and 1000+ counts', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await serve(page, fullBoard);
    await openBoard(page, '/candidates/board');
    await expect(page.getByText(LONG_NAME)).toBeVisible();
    await expect(
      columnOf(page, 'NEW').getByRole('heading', { level: 2 }),
    ).toContainText('1000+');
    await checkAccessibility(page, info);
    await shot(page, info, 'admin', 'full', async () => {
      await openBoard(page, '/candidates/board');
      await expect(page.getByText(LONG_NAME)).toBeVisible();
    });

    await page.route('**/api/v1/applications/board/NEW?**', (route) =>
      route.fulfill({
        json: column('NEW', [mockCard(7, 'NEW', 'Лука Верещагін')], 1000, null),
      }),
    );
    await columnOf(page, 'NEW')
      .getByRole('button', { name: messages.candidates.list.loadMore })
      .click();
    await expect(page.getByText('Лука Верещагін')).toBeVisible();
  });

  test('words every polygraph state on the card [POLY-05, D242]', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await serve(page, chipBoard);
    const open = async () => {
      await openBoard(page, '/candidates/board?stage=POLYGRAPH');
      const lines = columnOf(page, 'POLYGRAPH').locator(
        '[data-board-interview]',
      );
      await expect(lines).toHaveText(POLYGRAPH_CHIPS.map(([, , text]) => text));
    };
    await open();
    await checkAccessibility(page, info);
    await forEachTheme(page, async (theme) => {
      await open();
      await expectNoWallClock(page);
      const lines = columnOf(page, 'POLYGRAPH').locator(
        '[data-board-interview]',
      );
      await columnOf(page, 'POLYGRAPH').scrollIntoViewIfNeeded();
      await expect(lines.first()).toBeInViewport({ ratio: 1 });
      await captureScreen(
        page,
        info,
        `410-admin-board-polygraph-chips-${viewportOf(info)}-${theme}.png`,
        'phase-3',
      );
    });
  });

  test('renders filtered empty, empty, loading, error and stale states', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await serve(page, emptyBoard);
    await shot(page, info, 'admin', 'filtered-empty', async () => {
      await openHydrated(page, '/candidates/board?mine=true');
      await expect(
        page.getByText(messages.candidates.list.filteredEmpty.title),
      ).toBeVisible();
    });
    await shot(page, info, 'admin', 'empty', async () => {
      await openHydrated(page, '/candidates/board');
      await expect(
        page.getByText(board.empty.title.replace('{vertical}', 'Гемблінг')),
      ).toBeVisible();
    });
    await page.unroute(BOARD_API);

    const verticals = await page.request.get('/api/v1/verticals');
    const other = (
      (await verticals.json()) as { items: { id: string; name: string }[] }
    ).items.find((item) => item.name === 'Крипто')!;
    const switchVertical = async () => {
      await openHydrated(page, '/candidates/board');
      await page
        .getByRole('combobox', { name: board.vertical })
        .filter({ visible: true })
        .click();
      await page.getByRole('option', { name: other.name }).click();
      await expect(page).toHaveURL(new RegExp(`vertical=${other.id}`));
    };
    await shot(page, info, 'admin', 'loading', async () => {
      await page.unroute(BOARD_API);
      await page.route(BOARD_API, (route) =>
        route.request().url().includes(other.id)
          ? new Promise<void>(() => undefined)
          : route.continue(),
      );
      await switchVertical();
      await expect(page.locator('[data-board-column]')).toHaveCount(0);
    });
    await shot(page, info, 'admin', 'error', async () => {
      await page.unroute(BOARD_API);
      await page.route(BOARD_API, (route) =>
        route.request().url().includes(other.id)
          ? route.fulfill({
              status: 500,
              json: { error: { code: 'INTERNAL' } },
            })
          : route.continue(),
      );
      await switchVertical();
      await expect(
        page.getByRole('button', { name: messages.common.retry }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-board-column]')).toHaveCount(0);
    });

    if (viewportOf(info) !== 'desktop') return;
    await serve(page, fullBoard);
    await shot(page, info, 'admin', 'stale', async () => {
      await serve(page, fullBoard);
      await openHydrated(page, '/candidates/board');
      await expect(page.getByText(LONG_NAME)).toBeVisible();
      await page.unroute(BOARD_API);
      await page.route(BOARD_API, (route) =>
        route.fulfill({ status: 500, json: { error: { code: 'INTERNAL' } } }),
      );
      await page.getByRole('button', { name: board.refresh }).click();
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: board.staleBanner.split('.')[0]! }),
      ).toBeVisible({ timeout: 30_000 });
    });
  });
});

test.describe('Head Recruiter board at the polygraph [POLY-05, PIPE-06]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  async function atPolygraph(page: Page, info: TestInfo, label: string) {
    const item = await seed(info, label);
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(item.applicationId, 'POLYGRAPH');
    await addPolygraphAttempt(item.applicationId);
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page, `${BOARD}&stage=POLYGRAPH`);
    return item;
  }

  async function openMoveBack(page: Page, item: Seeded) {
    await reveal(page, item);
    await chooseMenu(page, item, stages.TL_INTERVIEW);
    await expect(dialogOf(page)).toContainText(
      messages.applications.polygraph.cancelConsequence,
    );
  }

  test('warns that the way back cancels the unfinished polygraph', async ({
    page,
  }, info) => {
    const item = await atPolygraph(page, info, 'назад з поліграфа дошка');
    await expect(cardOf(page, item)).toContainText(
      messages.applications.polygraph.states.UNASSIGNED,
    );
    await moreOf(page, item).click();
    await expect(page.getByText(board.drop.offerNeedsReview)).toBeVisible();
    await page.keyboard.press('Escape');
    await forEachTheme(page, async (theme) => {
      await openBoard(page, `${BOARD}&stage=POLYGRAPH`);
      await openMoveBack(page, item);
      await checkAccessibility(page, info);
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `410-head-recruiter-board-polygraph-move-back-dialog-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true },
      );
      await page.keyboard.press('Escape');
    });
  });

  test('refuses a drag to the offer with the reason', async ({
    page,
  }, info) => {
    desktopOnly(info);
    const item = await atPolygraph(page, info, 'перетяг в офер');
    await forEachTheme(page, async (theme) => {
      await openBoard(page, `${BOARD}&stage=POLYGRAPH`);
      await reveal(page, item);
      await armDrag(page, item);
      await dragOver(page, item, 'OFFER');
      await expect(
        columnOf(page, 'OFFER').getByText(board.drop.offerNeedsReview),
      ).toBeVisible();
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `410-head-recruiter-board-polygraph-offer-refusal-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true, keepFocus: true },
      );
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });
    await expect(
      columnOf(page, 'POLYGRAPH').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);
  });
});

test.describe('Recruiter board during a polygraph correction [POLY-05, D258]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('words a returned result as awaiting the conclusion', async ({
    page,
  }, info) => {
    const item = await seed(info, 'виправлення поліграфа');
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(item.applicationId, 'POLYGRAPH');
    const attemptId = await addPolygraphAttempt(item.applicationId);
    await withOwner(
      (sql) => sql`
        update app.polygraph
        set status = 'RESULT_RETURNED', scheduled_at = '2026-11-12T10:00:00.000Z',
          hr_user_id = (select id from app.app_user where email = 'hr@demo'),
          city = 'Київ', address = 'вул. Хрещатик, 1',
          review_comment = 'Уточніть висновок'
        where id = ${attemptId}`,
    );
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page, `${BOARD}&stage=POLYGRAPH`);
    await expect(
      cardOf(page, item).locator('[data-board-interview]'),
    ).toHaveText(messages.applications.polygraph.states.AWAITING_RESULT);
  });
});

test.describe('Head Recruiter board at the offer [PIPE-06, D241]', () => {
  test.use({ storageState: sessionFile(HEAD) });

  async function atOffer(page: Page, info: TestInfo, label: string) {
    const item = await seed(info, label);
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(item.applicationId, 'OFFER');
    await freezeGalleryClock(page, { wallClock: true });
    await openBoard(page, `${BOARD}&stage=OFFER`);
    return item;
  }

  async function openFromMenu(page: Page, item: Seeded) {
    await reveal(page, item);
    await chooseMenu(page, item, stages.POLYGRAPH);
    await expect(dialogOf(page)).toContainText(
      copy.moveBack.consequenceAttempt,
    );
  }

  test('moves a card back to the polygraph', async ({ page }, info) => {
    const item = await atOffer(page, info, 'назад з офера дошка');
    await openFromMenu(page, item);
    const dialog = dialogOf(page);
    await expect(dialog).not.toContainText(copy.moveBack.consequenceDecision);
    await checkAccessibility(page, info);
    await dialog.getByRole('textbox').fill('Потрібна нова перевірка');
    await dialog
      .getByRole('button', {
        name: copy.menu.moveBackTo.replace('{stage}', stages.POLYGRAPH),
      })
      .click();
    await expect(
      toast(
        page,
        messages.candidates.history.events.stageChanged
          .replace('{from}', stages.OFFER)
          .replace('{to}', stages.POLYGRAPH),
      ),
    ).toBeVisible();
    await expect(
      columnOf(page, 'POLYGRAPH').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);
  });

  test('captures the move back dialog', async ({ page }, info) => {
    const item = await atOffer(page, info, 'вікно повернення з офера');
    await forEachTheme(page, async (theme) => {
      await openBoard(page, `${BOARD}&stage=OFFER`);
      await openFromMenu(page, item);
      await expectNoWallClock(page);
      await captureScreen(
        page,
        info,
        `401-head-recruiter-board-move-back-offer-dialog-${viewportOf(info)}-${theme}.png`,
        'phase-3',
        { deviceViewport: true },
      );
      await page.keyboard.press('Escape');
    });
  });
});

test.describe('Head HR board first day [PROB-01]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  let template: string | null = null;
  let confirmed: Seeded | null = null;
  test.afterEach(async () => {
    await cleanupProbation(confirmed);
    await reopenFilledVacancy();
    await retireTemplate(template);
    confirmed = null;
    template = null;
  });

  test('confirms the first day from the board move', async ({ page }, info) => {
    template = await ensureTemplate();
    const item = await seed(info, 'перший день з дошки');
    confirmed = item;
    await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
    await placeLate(item.applicationId, 'OFFER');
    await acceptOffer(item.applicationId);
    await openHydrated(page, `${BOARD}&stage=OFFER`);
    await expect(columnOf(page, 'OFFER').first()).toBeAttached();
    await reveal(page, item);
    const title = messages.applications.probation.actions.confirmFirstDay;

    if (viewportOf(info) === 'mobile')
      await chooseMenu(page, item, stages.PROBATION);
    else {
      await linkOf(page, item).focus();
      await expect(linkOf(page, item)).toHaveAttribute(
        'aria-roledescription',
        /.+/,
      );
      const live = page.locator('[id^="DndLiveRegion"]');
      await page.keyboard.press('Space');
      await expect(live).toContainText(item.name);
      await expect(async () => {
        if (!(await live.textContent())?.includes(title))
          await page.keyboard.press('ArrowRight');
        await expect(live).toContainText(title, { timeout: 1_000 });
      }).toPass();
      await page.keyboard.press('Space');
    }
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByRole('button', { name: title, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      columnOf(page, 'PROBATION').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);
  });
});

const CANCEL_AT = '2030-03-01T12:30:00.000Z';
const CANCEL_TEXT =
  'Добрий день! Поліграф 01.03.2030 о 14:30 (за Києвом) скасовано.';

async function atScheduledPolygraph(info: TestInfo, label: string) {
  const item = await seed(info, label);
  await advance(RECRUITER, item.applicationId, 'SUBMITTED_TO_TL');
  await placeLate(item.applicationId, 'POLYGRAPH');
  const handle = `e2e_${item.candidateId.replaceAll('-', '').slice(-12)}`;
  await withOwner(async (sql) => {
    await sql`
      insert into app.polygraph (application_id, attempt_no, status, hr_user_id,
        scheduled_at, city, address)
      select ${item.applicationId}, 1, 'SCHEDULED', id,
        ${CANCEL_AT}::timestamptz, 'Київ', 'вул. Демонстраційна, 14'
      from app.app_user where email = 'hr@demo'`;
    await sql`
      update app.candidate
      set telegram = ${`@${handle}`}, telegram_normalized = ${handle}
      where id = ${item.candidateId}`;
  });
  return { ...item, handle };
}

async function openPolygraphColumn(page: Page) {
  await openHydrated(page, `${BOARD}&stage=POLYGRAPH`);
  await expect(
    page.locator('[data-board-column="POLYGRAPH"]').first(),
  ).toBeAttached();
}

const cancellationNotice = (page: Page) =>
  page.getByRole('dialog', {
    name: messages.applications.pipeline.cancellation.title,
  });

async function expectCancellation(
  page: Page,
  info: TestInfo,
  handle: string,
  role: string,
  theme: string,
) {
  const notice = cancellationNotice(page);
  await expect(notice).toContainText(CANCEL_TEXT);
  await expect(
    notice.getByRole('button', {
      name: messages.applications.pipeline.message.copy,
    }),
  ).toBeVisible();
  await expect(
    notice.getByRole('link', {
      name: messages.applications.pipeline.message.openTelegram,
    }),
  ).toHaveAttribute('href', `https://t.me/${handle}`);
  await checkAccessibility(page, info);
  await expectNoWallClock(page);
  await captureScreen(
    page,
    info,
    `417-${role}-board-polygraph-cancelled-${viewportOf(info)}-${theme}.png`,
    'phase-3',
    { deviceViewport: true },
  );
  await notice
    .getByRole('button', { name: messages.common.close })
    .first()
    .click();
  await expect(notice).toBeHidden();
}

async function confirmMoveBack(page: Page) {
  const dialog = dialogOf(page);
  await dialog.getByRole('textbox').fill('Потрібна ще одна співбесіда');
  await dialog
    .getByRole('button', {
      name: copy.menu.moveBackTo.replace('{stage}', stages.TL_INTERVIEW),
      exact: true,
    })
    .click();
}

test.describe('cancellation text for the recruiter on the board [POLY-02, D244, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('offers the text after a withdrawal from the menu', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await forEachTheme(page, async (theme) => {
      const item = await atScheduledPolygraph(info, `самовідвід ${theme}`);
      await openPolygraphColumn(page);
      await reveal(page, item);
      await chooseMenu(page, item, messages.candidates.close.withdraw);
      await dialogOf(page)
        .getByRole('button', {
          name: messages.candidates.close.withdrawConfirm,
          exact: true,
        })
        .click();
      await expectCancellation(page, info, item.handle, 'recruiter', theme);
      await expect(cardOf(page, item)).toHaveCount(0);
      await expect(page.locator(':focus')).toHaveCount(1);
    });
  });
});

test.describe('cancellation text for the head of HR on the board [POLY-02, D244, SHOT-01..03]', () => {
  test.use({ storageState: sessionFile('head.hr@demo') });

  test('keeps the text after the move back removed the card', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    await forEachTheme(page, async (theme) => {
      const item = await atScheduledPolygraph(info, `повернення ${theme}`);
      await openPolygraphColumn(page);
      await reveal(page, item);
      await chooseMenu(page, item, stages.TL_INTERVIEW);
      await confirmMoveBack(page);
      await expect(cardOf(page, item)).toHaveCount(0);
      await expectCancellation(page, info, item.handle, 'head-hr', theme);
    });
  });
});

test.describe('cancellation text after a late read on the board [POLY-02, D244]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('keeps the success toast off a text that arrives after the write', async ({
    page,
  }, info) => {
    await freezeGalleryClock(page, { wallClock: true });
    const item = await atScheduledPolygraph(info, 'пізнє читання');
    await openPolygraphColumn(page);
    let markRead = () => {};
    const read = new Promise<void>((resolve) => (markRead = resolve));
    let markWritten = () => {};
    const written = new Promise<void>((resolve) => (markWritten = resolve));
    await page.route('**/polygraph?includePlanning=true', async (route) => {
      const response = await route.fetch();
      markRead();
      await written;
      await route.fulfill({ response });
    });
    await reveal(page, item);
    await chooseMenu(page, item, messages.candidates.close.withdraw);
    await read;
    await dialogOf(page)
      .getByRole('button', {
        name: messages.candidates.close.withdrawConfirm,
        exact: true,
      })
      .click();
    const success = toast(page, messages.candidates.close.withdrawn);
    await expect(success).toBeVisible();
    markWritten();
    await expect(cancellationNotice(page)).toContainText(CANCEL_TEXT);
    await expect(success).toHaveCount(1);
    expect(await success.isVisible()).toBe(false);
  });
});

test.describe('cancellation text after a drag on the board [POLY-02, D244]', () => {
  test.use({ storageState: sessionFile('admin@demo') });

  test('offers the text after a drag back', async ({ page }, info) => {
    desktopOnly(info);
    await freezeGalleryClock(page, { wallClock: true });
    const item = await atScheduledPolygraph(info, 'перетяг назад');
    await openPolygraphColumn(page);
    await reveal(page, item);
    await armDrag(page, item);
    await dragOver(page, item, 'TL_INTERVIEW');
    await page.mouse.up();
    await confirmMoveBack(page);
    const notice = cancellationNotice(page);
    await expect(notice).toContainText(CANCEL_TEXT);
    await notice
      .getByRole('button', { name: messages.common.close })
      .first()
      .click();
    await expect(notice).toBeHidden();
    await expect(linkOf(page, item)).toBeFocused();
    await expect(
      columnOf(page, 'TL_INTERVIEW').locator(
        `[data-board-card="${item.applicationId}"]`,
      ),
    ).toHaveCount(1);
  });
});
