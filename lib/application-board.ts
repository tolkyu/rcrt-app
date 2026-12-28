import { transitionFor } from '../server/domain/pipeline/transitions';
import type { BLOCK_TEXT } from './application-actions';
import type { PipelineKind } from './application-pipeline';
import { ACTIVE_APPLICATION_STAGES, isHrStage } from './candidate-options';
import type { CloseKind } from './candidate-close';
import type { Me } from './schemas/me';
import type {
  ApplicationBoard,
  BoardCard,
  BoardColumn,
  BoardStage,
} from './schemas/application-board';
import { BOARD_COUNT_CAP } from './application-board-options';
import { formatBoardVacancyNumber } from './vacancy-number';

export const BOARD_STAGES = ACTIVE_APPLICATION_STAGES;
export const BOARD_BUILT_STAGES = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
] as const satisfies readonly BoardStage[];

const SCREENING_STAGES: readonly BoardStage[] = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface BoardFilters {
  readonly verticalId: string;
  readonly vacancyId?: string;
  readonly mine: boolean;
}

export interface BoardUrlState {
  readonly vertical: string | null;
  readonly vacancy: string | null;
  readonly mine: boolean;
  readonly stage: BoardStage | null;
}

type Params = Pick<URLSearchParams, 'get'>;

const uuidParam = (params: Params, name: string) => {
  const value = params.get(name);
  return value !== null && UUID.test(value) ? value.toLowerCase() : null;
};

export const isBoardStage = (value: unknown): value is BoardStage =>
  BOARD_STAGES.some((stage) => stage === value);

export function parseBoardUrl(params: Params): BoardUrlState {
  const stage = params.get('stage');
  return {
    vertical: uuidParam(params, 'vertical'),
    vacancy: uuidParam(params, 'vacancy'),
    mine: params.get('mine') === 'true',
    stage: isBoardStage(stage) ? stage : null,
  };
}

export function boardUrlSearch(state: BoardUrlState): string {
  const search = new URLSearchParams();
  if (state.vertical) search.set('vertical', state.vertical);
  if (state.vacancy) search.set('vacancy', state.vacancy);
  if (state.mine) search.set('mine', 'true');
  if (state.stage) search.set('stage', state.stage);
  return search.toString();
}

export function boardApiSearch(
  filters: BoardFilters,
  cursor?: string | null,
): string {
  const search = new URLSearchParams({ verticalId: filters.verticalId });
  if (filters.vacancyId) search.set('vacancyId', filters.vacancyId);
  if (filters.mine) search.set('mine', 'true');
  if (cursor) search.set('cursor', cursor);
  return search.toString();
}

export function visibleBoardStages(
  grants: Me['grants'],
): readonly BoardStage[] {
  const reads = grants.filter(
    (grant) => grant.permission === 'application.read',
  );
  const first = reads.reduce<number>((lowest, grant) => {
    if (grant.scope === 'SUBMITTED_TO_ME')
      return Math.min(lowest, BOARD_STAGES.indexOf('SUBMITTED_TO_TL'));
    if (grant.scope === 'VERTICAL_FROM_STAGE') {
      const index = BOARD_STAGES.findIndex((stage) => stage === grant.stage);
      return index < 0 ? lowest : Math.min(lowest, index);
    }
    return 0;
  }, BOARD_STAGES.length);
  return BOARD_STAGES.slice(first);
}

export type BoardMove = {
  readonly kind:
    | Extract<
        PipelineKind,
        'start' | 'submit' | 'moveBack' | 'schedule' | 'pass'
      >
    | 'confirmFirstDay';
  readonly to: BoardStage;
};

const MOVE_KIND: Partial<
  Record<BoardCard['actions'][number]['action'], BoardMove['kind']>
> = {
  START_SCREENING: 'start',
  SUBMIT_TO_TL: 'submit',
  MOVE_BACK: 'moveBack',
  SCHEDULE_TL_INTERVIEW: 'schedule',
  TL_INTERVIEW_PASS: 'pass',
};

export function cardMoves(card: BoardCard): readonly BoardMove[] {
  return card.actions.flatMap(({ action, to, onBehalf }) => {
    const kind = MOVE_KIND[action];
    if (kind === 'pass' && !onBehalf) return [];
    return kind && isBoardStage(to) ? [{ kind, to }] : [];
  });
}

export function canConfirmFirstDay(grants: Me['grants'], verticalId: string) {
  return grants.some(
    (grant) =>
      grant.permission === 'application.move.probation' &&
      (grant.verticalIds === null || grant.verticalIds.includes(verticalId)),
  );
}

const firstDayMove = (card: BoardCard, confirms: boolean): BoardMove | null =>
  confirms && card.stage === 'OFFER' && card.offerState?.state === 'ACCEPTED'
    ? { kind: 'confirmFirstDay', to: 'PROBATION' }
    : null;

const boardMoves = (
  card: BoardCard,
  confirms: boolean,
): readonly BoardMove[] => {
  const firstDay = firstDayMove(card, confirms);
  return firstDay ? [...cardMoves(card), firstDay] : cardMoves(card);
};

export const cardCloseKinds = (card: BoardCard): readonly CloseKind[] =>
  card.actions.flatMap(({ action }) =>
    action === 'REJECT'
      ? ['reject' as const]
      : action === 'WITHDRAW'
        ? ['withdraw' as const]
        : [],
  );

export interface BoardDecision {
  readonly kind: Extract<PipelineKind, 'accept' | 'decline'>;
}

export function cardDecisions(
  card: BoardCard,
): readonly BoardDecision['kind'][] {
  const own = card.actions.filter(({ onBehalf }) => !onBehalf);
  return [
    ...(own.some(({ action }) => action === 'TL_ACCEPT')
      ? ['accept' as const]
      : []),
    ...(own.some(({ action }) => action === 'TL_DECLINE')
      ? ['decline' as const]
      : []),
  ];
}

export const isDecisionCard = (card: BoardCard) =>
  cardDecisions(card).length > 0;

const INTERVIEW_BUTTONS = [
  ['notPass', 'TL_INTERVIEW_REJECT'],
  ['pass', 'TL_INTERVIEW_PASS'],
  ['acceptCounter', 'TL_CONFIRM_COUNTER'],
] as const;

export type BoardInterviewButton = (typeof INTERVIEW_BUTTONS)[number][0];

export const cardInterviewButtons = (
  card: BoardCard,
): readonly BoardInterviewButton[] =>
  INTERVIEW_BUTTONS.filter(([, code]) =>
    card.actions.some((item) => item.action === code && !item.onBehalf),
  ).map(([kind]) => kind);

export type DropReason =
  | 'notAdjacent'
  | 'back'
  | 'backPolygraph'
  | 'moveBackClosed'
  | 'builtLater'
  | 'teamLead'
  | 'tlNotAccepted'
  | 'notHeld'
  | 'offerNeedsReview'
  | keyof typeof BLOCK_TEXT;

export type DropVerdict =
  | { readonly allowed: true; readonly move: BoardMove }
  | { readonly allowed: false; readonly reason: DropReason | null };

const FORWARD_ACTION: Partial<
  Record<BoardStage, BoardCard['blocked'][number]['action']>
> = {
  NEW: 'START_SCREENING',
  IN_WORK: 'SUBMIT_TO_TL',
  SUBMITTED_TO_TL: 'SCHEDULE_TL_INTERVIEW',
  TL_INTERVIEW: 'TL_INTERVIEW_PASS',
};

const interviewHeld = ({ interview }: BoardCard, now: Date) =>
  (interview?.status === 'SCHEDULED' ||
    interview?.status === 'RESCHEDULE_PENDING') &&
  Date.parse(interview.scheduledAt) <= now.getTime();

function blockedReason(
  card: BoardCard,
  action: BoardCard['blocked'][number]['action'],
): DropReason | null {
  const blocked = card.blocked.find((item) => item.action === action);
  if (
    !blocked ||
    blocked.reason === 'OTHER_OWNER' ||
    blocked.reason === 'UNDO_WINDOW_EXPIRED'
  )
    return null;
  return blocked.reason;
}

const reviewTarget = ({ stage }: BoardCard) =>
  transitionFor('POLYGRAPH_CONFIRM', stage)?.to;

export function dropVerdict(
  card: BoardCard,
  target: BoardStage,
  now = new Date(),
  confirms = false,
): DropVerdict {
  const move = boardMoves(card, confirms).find((item) => item.to === target);
  if (move) return { allowed: true, move };
  if (isDecisionCard(card)) return { allowed: false, reason: 'teamLead' };
  const from = BOARD_STAGES.indexOf(card.stage);
  const to = BOARD_STAGES.indexOf(target);
  if (target === reviewTarget(card))
    return { allowed: false, reason: 'offerNeedsReview' };
  if (!BOARD_BUILT_STAGES.some((stage) => stage === target))
    return { allowed: false, reason: 'builtLater' };
  if (Math.abs(from - to) !== 1)
    return { allowed: false, reason: 'notAdjacent' };
  if (to < from) {
    const reason =
      blockedReason(card, 'MOVE_BACK') ??
      (isHrStage(card.stage) ? 'backPolygraph' : 'back');
    return {
      allowed: false,
      reason: reason === 'VACANCY_CLOSED' ? 'moveBackClosed' : reason,
    };
  }
  if (card.stage === 'SUBMITTED_TO_TL' && card.tlDecision === 'PENDING')
    return { allowed: false, reason: 'tlNotAccepted' };
  const forward = FORWARD_ACTION[card.stage];
  const blocked = forward ? blockedReason(card, forward) : null;
  const early = card.stage === 'TL_INTERVIEW' && !interviewHeld(card, now);
  return { allowed: false, reason: blocked ?? (early ? 'notHeld' : null) };
}

export const movableCard = (card: BoardCard, confirms = false) =>
  boardMoves(card, confirms).length > 0;

const replaceColumn = (
  board: ApplicationBoard,
  stage: BoardStage,
  update: (column: BoardColumn) => BoardColumn,
): ApplicationBoard => ({
  columns: board.columns.map((column) =>
    column.stage === stage ? update(column) : column,
  ),
});

export function appendItems(
  column: BoardColumn,
  page: BoardColumn,
): BoardColumn {
  const known = new Set(column.items.map((item) => item.id));
  return {
    ...column,
    items: [
      ...column.items,
      ...page.items.filter((item) => !known.has(item.id)),
    ],
    nextCursor: page.nextCursor,
  };
}

export function appendColumnPage(
  board: ApplicationBoard,
  stage: BoardStage,
  after: string,
  page: BoardColumn,
): ApplicationBoard {
  return replaceColumn(board, stage, (column) =>
    column.nextCursor === after ? appendItems(column, page) : column,
  );
}

export function moveCardInBoard(
  board: ApplicationBoard,
  applicationId: string,
  next: { stage: BoardStage; version: number; stageEnteredAt: string },
): ApplicationBoard {
  const card = findBoardCard(board, applicationId);
  if (!card || card.stage === next.stage) return board;
  const moved: BoardCard = {
    ...card,
    stage: next.stage,
    version: next.version,
    stageEnteredAt: next.stageEnteredAt,
    tlDecision:
      card.stage === 'TL_INTERVIEW' && next.stage === 'SUBMITTED_TO_TL'
        ? 'ACCEPTED'
        : null,
    interview: null,
    polygraph: null,
    offerState: null,
    blocked: [],
    actions: [],
  };
  return {
    columns: board.columns.map((column) => {
      const without = column.items.filter((item) => item.id !== applicationId);
      const left = without.length !== column.items.length;
      if (column.stage === next.stage)
        return {
          ...column,
          count: left
            ? column.count
            : Math.min(column.count + 1, BOARD_COUNT_CAP),
          countCapped:
            column.countCapped || (!left && column.count >= BOARD_COUNT_CAP),
          items: [moved, ...without],
        };
      return left
        ? { ...column, count: Math.max(column.count - 1, 0), items: without }
        : column;
    }),
  };
}

export const findBoardCard = (
  board: ApplicationBoard | undefined,
  applicationId: string,
): BoardCard | undefined =>
  board?.columns
    .flatMap((column) => column.items)
    .find((item) => item.id === applicationId);

export const sortVerticals = <T extends { readonly name: string }>(
  verticals: readonly T[],
): readonly T[] =>
  [...verticals].sort((a, b) => a.name.localeCompare(b.name, 'uk'));

export function resolveBoardVertical(
  verticals: readonly { readonly id: string; readonly name: string }[],
  preferred: readonly (string | null | undefined)[],
): string | null {
  for (const id of preferred)
    if (id && verticals.some((vertical) => vertical.id === id)) return id;
  return sortVerticals(verticals)[0]?.id ?? null;
}

export function canFilterMine(grants: Me['grants']): boolean {
  return grants.some(
    (grant) =>
      grant.permission === 'application.read' &&
      (grant.scope === 'GLOBAL' ||
        grant.scope === 'VERTICAL' ||
        grant.scope === 'OWN'),
  );
}

export { formatBoardVacancyNumber };

export function daysInStage(enteredAt: string, now: Date): number {
  return Math.max(
    0,
    Math.floor((now.getTime() - Date.parse(enteredAt)) / 86_400_000),
  );
}

export function acceptCardInBoard(
  board: ApplicationBoard,
  applicationId: string,
): ApplicationBoard {
  return {
    columns: board.columns.map((column) => ({
      ...column,
      items: column.items.map((item) =>
        item.id === applicationId
          ? { ...item, tlDecision: 'ACCEPTED' as const, actions: [] }
          : item,
      ),
    })),
  };
}

export function removeCardFromBoard(
  board: ApplicationBoard,
  applicationId: string,
): ApplicationBoard {
  return {
    columns: board.columns.map((column) => {
      const items = column.items.filter((item) => item.id !== applicationId);
      return items.length === column.items.length
        ? column
        : { ...column, count: Math.max(column.count - 1, 0), items };
    }),
  };
}

export type MenuTarget =
  | { readonly stage: BoardStage; readonly move: BoardMove }
  | { readonly stage: BoardStage; readonly reason: DropReason };

export interface CardMenuPlan {
  readonly targets: readonly MenuTarget[];
  readonly closes: readonly CloseKind[];
  readonly usable: boolean;
}

export function cardMenuPlan(card: BoardCard, confirms = false): CardMenuPlan {
  const review = reviewTarget(card);
  const firstDay = firstDayMove(card, confirms)?.to;
  const targets = BOARD_STAGES.filter(
    (stage) =>
      stage !== card.stage &&
      (stage === review ||
        stage === firstDay ||
        BOARD_BUILT_STAGES.some((built) => built === stage)),
  ).flatMap((stage): MenuTarget[] => {
    const verdict = dropVerdict(card, stage, new Date(), confirms);
    if (verdict.allowed) return [{ stage, move: verdict.move }];
    const distant =
      verdict.reason === 'notAdjacent' &&
      !(
        SCREENING_STAGES.includes(card.stage) &&
        SCREENING_STAGES.includes(stage)
      );
    return verdict.reason && !distant
      ? [{ stage, reason: verdict.reason }]
      : [];
  });
  const closes = cardCloseKinds(card);
  return {
    targets,
    closes,
    usable: closes.length > 0 || targets.some((target) => 'move' in target),
  };
}
