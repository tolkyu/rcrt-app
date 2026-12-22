import type { PipelineKind } from './application-pipeline';
import type { BlockReasonCode } from './application-actions';
import { ACTIVE_APPLICATION_STAGES } from './candidate-options';
import type { CloseKind } from './candidate-close';
import type { Me } from './schemas/me';
import type {
  ApplicationBoard,
  BoardCard,
  BoardColumn,
  BoardStage,
} from './schemas/application-board';
import { BOARD_COUNT_CAP } from './application-board-options';

export const BOARD_STAGES = ACTIVE_APPLICATION_STAGES;
export const BOARD_BUILT_STAGES = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
] as const satisfies readonly BoardStage[];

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
  readonly kind: Extract<PipelineKind, 'start' | 'submit' | 'moveBack'>;
  readonly to: BoardStage;
};

const MOVE_KIND: Partial<
  Record<BoardCard['actions'][number]['action'], BoardMove['kind']>
> = {
  START_SCREENING: 'start',
  SUBMIT_TO_TL: 'submit',
  MOVE_BACK: 'moveBack',
};

export function cardMoves(card: BoardCard): readonly BoardMove[] {
  return card.actions.flatMap(({ action, to }) => {
    const kind = MOVE_KIND[action];
    return kind && isBoardStage(to) ? [{ kind, to }] : [];
  });
}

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

export type DropReason =
  | 'notAdjacent'
  | 'back'
  | 'builtLater'
  | 'teamLead'
  | 'otherOwner'
  | 'onHold'
  | 'notOpen'
  | 'noTeamLead';

export type DropVerdict =
  | { readonly allowed: true; readonly move: BoardMove }
  | { readonly allowed: false; readonly reason: DropReason | null };

const BLOCK_REASON: Record<BlockReasonCode, DropReason> = {
  VACANCY_ON_HOLD: 'onHold',
  VACANCY_CLOSED: 'notOpen',
  NO_TEAM_LEAD: 'noTeamLead',
  OTHER_OWNER: 'otherOwner',
};

const FORWARD_ACTION = {
  NEW: 'START_SCREENING',
  IN_WORK: 'SUBMIT_TO_TL',
} as const;

function blockedReason(card: BoardCard, stage: BoardStage): DropReason | null {
  if (stage !== 'NEW' && stage !== 'IN_WORK') return null;
  const blocked = card.blocked.find(
    (item) => item.action === FORWARD_ACTION[stage],
  );
  return blocked ? BLOCK_REASON[blocked.reason] : null;
}

export function dropVerdict(card: BoardCard, target: BoardStage): DropVerdict {
  const move = cardMoves(card).find((item) => item.to === target);
  if (move) return { allowed: true, move };
  if (isDecisionCard(card)) return { allowed: false, reason: 'teamLead' };
  const from = BOARD_STAGES.indexOf(card.stage);
  const to = BOARD_STAGES.indexOf(target);
  if (!BOARD_BUILT_STAGES.some((stage) => stage === target))
    return { allowed: false, reason: 'builtLater' };
  if (Math.abs(from - to) !== 1)
    return { allowed: false, reason: 'notAdjacent' };
  if (to < from) return { allowed: false, reason: 'back' };
  return { allowed: false, reason: blockedReason(card, card.stage) };
}

export const movableCard = (card: BoardCard) => cardMoves(card).length > 0;

export function countText(
  count: number,
  capped: boolean,
  format: (value: number) => string,
  over: string,
): string {
  return capped || count > BOARD_COUNT_CAP ? over : format(count);
}

const replaceColumn = (
  board: ApplicationBoard,
  stage: BoardStage,
  update: (column: BoardColumn) => BoardColumn,
): ApplicationBoard => ({
  columns: board.columns.map((column) =>
    column.stage === stage ? update(column) : column,
  ),
});

export function appendColumnPage(
  board: ApplicationBoard,
  stage: BoardStage,
  after: string,
  page: BoardColumn,
): ApplicationBoard {
  return replaceColumn(board, stage, (column) => {
    if (column.nextCursor !== after) return column;
    const known = new Set(column.items.map((item) => item.id));
    return {
      ...column,
      items: [
        ...column.items,
        ...page.items.filter((item) => !known.has(item.id)),
      ],
      nextCursor: page.nextCursor,
    };
  });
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
    tlDecision: null,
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

export const formatBoardVacancyNumber = (digits: string): string =>
  `V-${digits.padStart(4, '0')}`;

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

export function cardMenuPlan(card: BoardCard): CardMenuPlan {
  const targets = BOARD_BUILT_STAGES.filter(
    (stage) => stage !== card.stage,
  ).flatMap((stage): MenuTarget[] => {
    const verdict = dropVerdict(card, stage);
    if (verdict.allowed) return [{ stage, move: verdict.move }];
    return verdict.reason ? [{ stage, reason: verdict.reason }] : [];
  });
  const closes = cardCloseKinds(card);
  return {
    targets,
    closes,
    usable: closes.length > 0 || targets.some((target) => 'move' in target),
  };
}
