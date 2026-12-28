import { describe, expect, it } from 'vitest';
import {
  acceptCardInBoard,
  appendColumnPage,
  boardApiSearch,
  boardUrlSearch,
  canFilterMine,
  cardCloseKinds,
  cardDecisions,
  cardInterviewButtons,
  canConfirmFirstDay,
  cardMenuPlan,
  cardMoves,
  daysInStage,
  dropVerdict,
  movableCard,
  findBoardCard,
  formatBoardVacancyNumber,
  moveCardInBoard,
  parseBoardUrl,
  removeCardFromBoard,
  resolveBoardVertical,
  visibleBoardStages,
} from '@/lib/application-board';
import type { ApplicationState } from '@/server/domain/pipeline/machine';
import { PIPELINE_TRANSITIONS } from '@/server/domain/pipeline/transitions';
import { releasedActions } from '@/server/services/shared/pipeline-release';
import { BOARD_STAGES } from '@/lib/application-board';
import type { Me } from '@/lib/schemas/me';
import type {
  ApplicationBoard,
  BoardCard,
  BoardStage,
} from '@/lib/schemas/application-board';

const ID = '4f6c1d52-3a3b-4c52-9d0e-0a1b2c3d4e5f';
const OTHER = '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';

type Action = BoardCard['actions'][number];
const action = (
  code: Action['action'],
  to: Action['to'],
  onBehalf = false,
): Action => ({ action: code, to, onBehalf });

const card = (overrides: Partial<BoardCard> = {}): BoardCard => ({
  id: ID,
  version: 3,
  stage: 'NEW',
  candidate: { id: OTHER, fullName: 'Андрій Мельник', initials: 'АМ' },
  vacancy: { id: OTHER, number: '9', title: 'Медіабаєр — Facebook' },
  owner: { id: ID, fullName: 'Олена Коваль' },
  stageEnteredAt: '2026-11-13T09:00:00.000Z',
  tlDecision: null,
  isOwner: true,
  teamLeadName: null,
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: null,
  blocked: [],
  actions: [],
  ...overrides,
});

const board = (cards: readonly BoardCard[]): ApplicationBoard => ({
  columns: BOARD_STAGES.map((stage) => {
    const items = cards.filter((item) => item.stage === stage);
    return {
      stage,
      count: items.length,
      countCapped: false,
      items,
      nextCursor: null,
    };
  }),
});

describe('Team Lead accept', () => {
  it('keeps the card in its column as accepted and without further actions', () => {
    const pending = card({
      stage: 'SUBMITTED_TO_TL',
      tlDecision: 'PENDING',
      actions: [
        { action: 'TL_ACCEPT', to: 'SUBMITTED_TO_TL', onBehalf: false },
      ],
    });
    const next = acceptCardInBoard(board([pending]), pending.id);
    expect(findBoardCard(next, pending.id)).toMatchObject({
      stage: 'SUBMITTED_TO_TL',
      tlDecision: 'ACCEPTED',
      actions: [],
    });
  });
});

const grant = (
  scope: Me['grants'][number]['scope'],
  stage: Me['grants'][number]['stage'] = null,
  permission: Me['grants'][number]['permission'] = 'application.read',
): Me['grants'][number] => ({ permission, scope, stage, verticalIds: null });

describe('parseBoardUrl and boardUrlSearch', () => {
  it.each([
    [
      'vertical=' + ID,
      { vertical: ID, vacancy: null, mine: false, stage: null },
    ],
    [
      'vertical=nope',
      { vertical: null, vacancy: null, mine: false, stage: null },
    ],
    [
      `vacancy=${OTHER.toUpperCase()}&mine=true&stage=OFFER`,
      { vertical: null, vacancy: OTHER, mine: true, stage: 'OFFER' },
    ],
    [
      'mine=1&stage=PROBATION_PASSED',
      { vertical: null, vacancy: null, mine: false, stage: null },
    ],
  ])('reads %s', (query, expected) => {
    expect(parseBoardUrl(new URLSearchParams(query))).toEqual(expected);
  });

  it('writes only the set filters and reads them back', () => {
    const state = {
      vertical: ID,
      vacancy: OTHER,
      mine: true,
      stage: 'IN_WORK' as const,
    };
    expect(boardUrlSearch(state)).toBe(
      `vertical=${ID}&vacancy=${OTHER}&mine=true&stage=IN_WORK`,
    );
    expect(parseBoardUrl(new URLSearchParams(boardUrlSearch(state)))).toEqual(
      state,
    );
    expect(
      boardUrlSearch({
        vertical: null,
        vacancy: null,
        mine: false,
        stage: null,
      }),
    ).toBe('');
  });

  it('builds the API query with a cursor', () => {
    expect(boardApiSearch({ verticalId: ID, mine: false })).toBe(
      `verticalId=${ID}`,
    );
    expect(
      boardApiSearch({ verticalId: ID, vacancyId: OTHER, mine: true }, 'abc'),
    ).toBe(`verticalId=${ID}&vacancyId=${OTHER}&mine=true&cursor=abc`);
  });
});

describe('visibleBoardStages', () => {
  it.each([
    ['recruiter', [grant('OWN')], 7],
    ['head recruiter', [grant('VERTICAL')], 7],
    ['admin', [grant('GLOBAL')], 7],
    ['team lead', [grant('SUBMITTED_TO_ME')], 5],
    ['hr', [grant('VERTICAL_FROM_STAGE', 'POLYGRAPH')], 3],
    [
      'recruiter also from polygraph',
      [grant('OWN'), grant('VERTICAL_FROM_STAGE', 'POLYGRAPH')],
      7,
    ],
    ['no read grant', [grant('OWN', null, 'candidate.read')], 0],
  ])('%s sees %i columns', (_role, grants, count) => {
    expect(visibleBoardStages(grants)).toHaveLength(count);
  });

  it('starts the team lead at the stage with the decision', () => {
    expect(visibleBoardStages([grant('SUBMITTED_TO_ME')])[0]).toBe(
      'SUBMITTED_TO_TL',
    );
    expect(
      visibleBoardStages([grant('VERTICAL_FROM_STAGE', 'POLYGRAPH')])[0],
    ).toBe('POLYGRAPH');
  });
});

describe('canFilterMine', () => {
  it('is hidden for the team lead and HR', () => {
    expect(canFilterMine([grant('SUBMITTED_TO_ME')])).toBe(false);
    expect(canFilterMine([grant('VERTICAL_FROM_STAGE', 'POLYGRAPH')])).toBe(
      false,
    );
    expect(canFilterMine([grant('OWN')])).toBe(true);
    expect(canFilterMine([grant('VERTICAL')])).toBe(true);
  });
});

describe('cards and server actions', () => {
  it('maps only listed move actions to dialogs', () => {
    const value = card({
      stage: 'SUBMITTED_TO_TL',
      actions: [
        action('MOVE_BACK', 'IN_WORK'),
        action('REJECT', 'REJECTED'),
        action('WITHDRAW', 'WITHDRAWN'),
      ],
    });
    expect(cardMoves(value)).toEqual([{ kind: 'moveBack', to: 'IN_WORK' }]);
    expect(cardCloseKinds(value)).toEqual(['reject', 'withdraw']);
    expect(cardDecisions(value)).toEqual([]);
  });

  it('keeps on-behalf decisions out of the board buttons', () => {
    const value = card({
      stage: 'SUBMITTED_TO_TL',
      actions: [
        action('TL_ACCEPT', 'SUBMITTED_TO_TL', true),
        action('TL_DECLINE', 'REJECTED', true),
      ],
    });
    expect(cardDecisions(value)).toEqual([]);
    const own = card({
      stage: 'SUBMITTED_TO_TL',
      actions: [
        action('TL_ACCEPT', 'SUBMITTED_TO_TL'),
        action('TL_DECLINE', 'REJECTED'),
      ],
    });
    expect(cardDecisions(own)).toEqual(['accept', 'decline']);
  });
});

describe('dropVerdict', () => {
  const start = action('START_SCREENING', 'IN_WORK');
  const submit = action('SUBMIT_TO_TL', 'SUBMITTED_TO_TL');
  const back = action('MOVE_BACK', 'IN_WORK');
  const cases: ReadonlyArray<
    readonly [string, BoardCard, BoardStage, 'allowed' | string | null]
  > = [
    [
      'NEW to IN_WORK when listed',
      card({ actions: [start] }),
      'IN_WORK',
      'allowed',
    ],
    ['NEW to IN_WORK when not listed, owner', card(), 'IN_WORK', null],
    [
      'NEW to IN_WORK, vacancy on hold',
      card({
        blocked: [{ action: 'START_SCREENING', reason: 'VACANCY_ON_HOLD' }],
      }),
      'IN_WORK',
      'VACANCY_ON_HOLD',
    ],
    [
      'NEW to IN_WORK, vacancy closed',
      card({
        blocked: [{ action: 'START_SCREENING', reason: 'VACANCY_CLOSED' }],
      }),
      'IN_WORK',
      'VACANCY_CLOSED',
    ],
    [
      'IN_WORK to SUBMITTED without a Team Lead',
      card({
        stage: 'IN_WORK',
        blocked: [{ action: 'SUBMIT_TO_TL', reason: 'NO_TEAM_LEAD' }],
      }),
      'SUBMITTED_TO_TL',
      'NO_TEAM_LEAD',
    ],
    [
      'NEW to SUBMITTED skips a stage',
      card({ actions: [start] }),
      'SUBMITTED_TO_TL',
      'notAdjacent',
    ],
    [
      'IN_WORK to SUBMITTED when listed',
      card({ stage: 'IN_WORK', actions: [submit] }),
      'SUBMITTED_TO_TL',
      'allowed',
    ],
    [
      'IN_WORK to NEW back',
      card({ stage: 'IN_WORK', actions: [submit] }),
      'NEW',
      'back',
    ],
    [
      'SUBMITTED to IN_WORK for the head recruiter',
      card({ stage: 'SUBMITTED_TO_TL', actions: [back] }),
      'IN_WORK',
      'allowed',
    ],
    [
      'SUBMITTED to IN_WORK without MOVE_BACK',
      card({ stage: 'SUBMITTED_TO_TL' }),
      'IN_WORK',
      'back',
    ],
    [
      'SUBMITTED to IN_WORK, vacancy cancelled',
      card({
        stage: 'SUBMITTED_TO_TL',
        blocked: [{ action: 'MOVE_BACK', reason: 'VACANCY_CLOSED' }],
      }),
      'IN_WORK',
      'moveBackClosed',
    ],
    [
      'SUBMITTED, not accepted, to the interview',
      card({
        stage: 'SUBMITTED_TO_TL',
        tlDecision: 'PENDING',
        actions: [back],
      }),
      'TL_INTERVIEW',
      'tlNotAccepted',
    ],
    [
      'SUBMITTED, accepted, on hold to the interview',
      card({
        stage: 'SUBMITTED_TO_TL',
        tlDecision: 'ACCEPTED',
        blocked: [
          { action: 'SCHEDULE_TL_INTERVIEW', reason: 'VACANCY_ON_HOLD' },
        ],
      }),
      'TL_INTERVIEW',
      'VACANCY_ON_HOLD',
    ],
    [
      'INTERVIEW to the polygraph before the start',
      card({
        stage: 'TL_INTERVIEW',
        interview: {
          status: 'SCHEDULED',
          scheduledAt: '2099-01-12T13:00:00.000Z',
          reschedule: null,
        },
      }),
      'POLYGRAPH',
      'notHeld',
    ],
    [
      'INTERVIEW back for a recruiter',
      card({ stage: 'TL_INTERVIEW' }),
      'SUBMITTED_TO_TL',
      'back',
    ],
    [
      'POLYGRAPH back to the interview',
      card({
        stage: 'POLYGRAPH',
        actions: [action('MOVE_BACK', 'TL_INTERVIEW')],
      }),
      'TL_INTERVIEW',
      'allowed',
    ],
    [
      'POLYGRAPH back for a recruiter names both heads',
      card({ stage: 'POLYGRAPH' }),
      'TL_INTERVIEW',
      'backPolygraph',
    ],
    [
      'OFFER back for a recruiter names both heads',
      card({ stage: 'OFFER' }),
      'POLYGRAPH',
      'backPolygraph',
    ],
    [
      'OFFER back to POLYGRAPH with MOVE_BACK',
      card({ stage: 'OFFER', actions: [action('MOVE_BACK', 'POLYGRAPH')] }),
      'POLYGRAPH',
      'allowed',
    ],
    [
      'the offer follows the confirmed result, not a drag',
      card({ stage: 'POLYGRAPH' }),
      'OFFER',
      'offerNeedsReview',
    ],
    [
      'team lead card to any column',
      card({
        stage: 'SUBMITTED_TO_TL',
        tlDecision: 'PENDING',
        actions: [
          action('TL_ACCEPT', 'SUBMITTED_TO_TL'),
          action('TL_DECLINE', 'REJECTED'),
        ],
      }),
      'IN_WORK',
      'teamLead',
    ],
  ];
  it.each(cases)('%s', (_name, value, target, expected) => {
    const verdict = dropVerdict(value, target);
    if (expected === 'allowed') expect(verdict.allowed).toBe(true);
    else expect(verdict).toEqual({ allowed: false, reason: expected });
  });
});

describe('board edits', () => {
  const first = card({
    id: ID,
    actions: [action('START_SCREENING', 'IN_WORK')],
  });
  const second = card({ id: OTHER, stage: 'IN_WORK' });

  it('moves a card to the head of the new column and fixes both counts', () => {
    const next = moveCardInBoard(board([first, second]), ID, {
      stage: 'IN_WORK',
      version: 4,
      stageEnteredAt: '2026-11-16T10:00:00.000Z',
    });
    const column = (stage: BoardStage) =>
      next.columns.find((item) => item.stage === stage);
    expect(column('NEW')).toMatchObject({ count: 0, items: [] });
    expect(column('IN_WORK')?.count).toBe(2);
    expect(column('IN_WORK')?.items.map((item) => item.id)).toEqual([
      ID,
      OTHER,
    ]);
    expect(column('IN_WORK')?.items[0]).toMatchObject({
      version: 4,
      actions: [],
      tlDecision: null,
    });
  });

  it('keeps a card that a refetch already moved', () => {
    const settled = board([
      card({
        id: ID,
        stage: 'IN_WORK',
        version: 5,
        actions: [action('SUBMIT_TO_TL', 'SUBMITTED_TO_TL')],
      }),
    ]);
    expect(
      moveCardInBoard(settled, ID, {
        stage: 'IN_WORK',
        version: 4,
        stageEnteredAt: '2026-11-16T10:00:00.000Z',
      }),
    ).toBe(settled);
  });

  it('removes a closed card and never goes below zero', () => {
    const next = removeCardFromBoard(board([first]), ID);
    expect(
      next.columns.every((item) => item.items.length === 0 && item.count === 0),
    ).toBe(true);
    expect(removeCardFromBoard(next, ID)).toEqual(next);
  });

  it('appends a page once, only for the cursor it was fetched with', () => {
    const base: ApplicationBoard = {
      columns: board([first]).columns.map((item) =>
        item.stage === 'NEW' ? { ...item, count: 3, nextCursor: 'c1' } : item,
      ),
    };
    const page = {
      stage: 'NEW' as const,
      count: 3,
      countCapped: false,
      items: [first, card({ id: OTHER })],
      nextCursor: 'c2',
    };
    const next = appendColumnPage(base, 'NEW', 'c1', page);
    const newColumn = next.columns.find((item) => item.stage === 'NEW');
    expect(newColumn?.items.map((item) => item.id)).toEqual([ID, OTHER]);
    expect(newColumn?.nextCursor).toBe('c2');
    expect(appendColumnPage(next, 'NEW', 'c1', page)).toEqual(next);
  });
});

describe('small helpers', () => {
  it('formats the vacancy number like the rest of the app', () => {
    expect(formatBoardVacancyNumber('9')).toBe('V-0009');
    expect(formatBoardVacancyNumber('12345')).toBe('V-12345');
  });

  it('counts whole days in the stage', () => {
    const now = new Date('2026-11-16T12:00:00.000Z');
    expect(daysInStage('2026-11-16T11:59:00.000Z', now)).toBe(0);
    expect(daysInStage('2026-11-13T12:00:00.000Z', now)).toBe(3);
    expect(daysInStage('2026-11-17T12:00:00.000Z', now)).toBe(0);
  });

  it('picks the URL vertical, then the last used one, then the first by name', () => {
    const verticals = [
      { id: OTHER, name: 'Крипто' },
      { id: ID, name: 'Гемблінг' },
    ];
    expect(resolveBoardVertical(verticals, [OTHER, ID])).toBe(OTHER);
    expect(resolveBoardVertical(verticals, [null, ID])).toBe(ID);
    expect(resolveBoardVertical(verticals, ['gone', 'all'])).toBe(ID);
    expect(resolveBoardVertical([], [ID])).toBeNull();
  });
});

describe('polygraph card menu [POLY-05, PIPE-06]', () => {
  const value = card({
    stage: 'POLYGRAPH',
    actions: [
      action('MOVE_BACK', 'TL_INTERVIEW'),
      action('REJECT', 'REJECTED'),
    ],
  });

  it('shows why the offer is not a move and keeps the way back', () => {
    expect(cardMenuPlan(value).targets).toEqual([
      {
        stage: 'TL_INTERVIEW',
        move: { kind: 'moveBack', to: 'TL_INTERVIEW' },
      },
      { stage: 'OFFER', reason: 'offerNeedsReview' },
    ]);
  });

  it('does not add the offer to the menu of an earlier stage', () => {
    expect(
      cardMenuPlan(card({ stage: 'TL_INTERVIEW' })).targets.map(
        (target) => target.stage,
      ),
    ).not.toContain('OFFER');
  });
});

describe('interview moves [PIPE-08, RESCH-01]', () => {
  const pass = (onBehalf: boolean) => ({
    ...action('TL_INTERVIEW_PASS', 'POLYGRAPH'),
    onBehalf,
  });

  it('drags to the polygraph only for a recruiting reader', () => {
    const own = card({ stage: 'TL_INTERVIEW', actions: [pass(false)] });
    const behalf = card({ stage: 'TL_INTERVIEW', actions: [pass(true)] });
    expect(cardMoves(own)).toEqual([]);
    expect(cardMoves(behalf)).toEqual([{ kind: 'pass', to: 'POLYGRAPH' }]);
  });

  it('opens the schedule dialog from an accepted card', () => {
    const value = card({
      stage: 'SUBMITTED_TO_TL',
      tlDecision: 'ACCEPTED',
      actions: [action('SCHEDULE_TL_INTERVIEW', 'TL_INTERVIEW')],
    });
    expect(dropVerdict(value, 'TL_INTERVIEW')).toEqual({
      allowed: true,
      move: { kind: 'schedule', to: 'TL_INTERVIEW' },
    });
  });

  it('gives the Team Lead buttons only for own actions', () => {
    expect(
      cardInterviewButtons(
        card({
          stage: 'TL_INTERVIEW',
          actions: [pass(false), action('TL_CONFIRM_COUNTER', 'TL_INTERVIEW')],
        }),
      ),
    ).toEqual(['pass', 'acceptCounter']);
    expect(
      cardInterviewButtons(
        card({ stage: 'TL_INTERVIEW', actions: [pass(true)] }),
      ),
    ).toEqual([]);
  });

  it('keeps the Team Lead decision after a move back to the Team Lead', () => {
    const moved = moveCardInBoard(
      board([card({ stage: 'TL_INTERVIEW' })]),
      card({}).id,
      {
        stage: 'SUBMITTED_TO_TL',
        version: 2,
        stageEnteredAt: '2026-11-02T09:00:00.000Z',
      },
    );
    expect(findBoardCard(moved, card({}).id)).toMatchObject({
      tlDecision: 'ACCEPTED',
      interview: null,
    });
  });
});

describe('a card on probation [PROB-05]', () => {
  const onProbation = {
    id: ID,
    stage: 'PROBATION',
    tlDecision: null,
    interview: null,
    blocked: [],
    actions: [],
  } as unknown as BoardCard;

  it('has no drop target and no menu', () => {
    for (const stage of BOARD_STAGES)
      expect(dropVerdict(onProbation, stage).allowed).toBe(false);
    expect(cardMoves(onProbation)).toEqual([]);
    expect(cardMenuPlan(onProbation)).toEqual({
      targets: [],
      closes: [],
      usable: false,
    });
  });

  it('gets no board action from the machine, whatever the grants', () => {
    const state: ApplicationState = {
      stage: 'PROBATION',
      version: 1,
      vacancyStatus: 'OPEN',
      teamLeadId: ID,
      vacancyTeamLeadId: ID,
      tlDecision: null,
      meetUrl: null,
      interview: null,
      undo: null,
      systemRejection: false,
      activeInGroup: false,
      vacancyDeleted: false,
    };
    const permissions = new Set(
      Object.values(PIPELINE_TRANSITIONS).flatMap((transition) => [
        transition.permission,
        ...('permissionFrom' in transition
          ? Object.values(transition.permissionFrom)
          : []),
      ]),
    );
    expect(
      releasedActions(state, {
        actorId: ID,
        permissions,
        clock: { now: () => new Date('2026-12-28T09:00:00.000Z') },
        undoPolicy: { deciderGraceMs: 2000, headRecruiterDays: 7 },
        canUndoClose: false,
      }),
    ).toEqual([]);
  });
});

describe('first day from the board [PROB-01]', () => {
  const accepted = card({
    stage: 'OFFER',
    offerState: { state: 'ACCEPTED' },
  });
  const move = { kind: 'confirmFirstDay', to: 'PROBATION' };

  it('allows an accepted offer to move to probation by drag and menu', () => {
    expect(dropVerdict(accepted, 'PROBATION', new Date(), true)).toEqual({
      allowed: true,
      move,
    });
    expect(movableCard(accepted, true)).toBe(true);
    expect(cardMenuPlan(accepted, true).targets).toContainEqual({
      stage: 'PROBATION',
      move,
    });
  });

  it.each([
    ['no grant', accepted, false],
    ['offer not accepted', card({ stage: 'OFFER' }), true],
    ['other stage', card({ stage: 'POLYGRAPH' }), true],
  ])('keeps the refusal for %s', (_, value, confirms) => {
    expect(dropVerdict(value, 'PROBATION', new Date(), confirms)).toEqual(
      dropVerdict(value, 'PROBATION'),
    );
    expect(movableCard(value, confirms)).toBe(movableCard(value));
    expect(cardMenuPlan(value, confirms)).toEqual(cardMenuPlan(value));
  });

  it.each([
    [['v1'], 'application.move.probation', true],
    [null, 'application.move.probation', true],
    [['v2'], 'application.move.probation', false],
    [['v1'], 'application.read', false],
  ] as const)(
    'reads the right from grants %j %s',
    (ids, permission, expected) => {
      expect(
        canConfirmFirstDay(
          [
            {
              permission,
              scope: ids ? 'VERTICAL' : 'GLOBAL',
              stage: null,
              verticalIds: ids && [...ids],
            },
          ],
          'v1',
        ),
      ).toBe(expected);
    },
  );
});
