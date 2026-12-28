import type {
  ApplicationBoard,
  BoardCard,
  BoardColumn,
  BoardStage,
} from '@/lib/schemas/application-board';

export const ID = '5b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d';
export const NAME = 'Соломія Гриценко';
export const filters = { verticalId: ID, mine: false };

export const cardId = (index: number) =>
  `5b0f7c1a-2a53-4c55-9d7e-${String(index).padStart(12, '0')}`;

export const card = (
  index: number,
  stage: BoardStage,
  overrides: Partial<BoardCard> = {},
): BoardCard => ({
  id: cardId(index),
  version: 1,
  stage,
  candidate: { id: cardId(index), fullName: NAME, initials: 'СГ' },
  vacancy: { id: ID, number: '9', title: 'Медіабаєр' },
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

export const column = (
  stage: BoardStage,
  items: BoardCard[] = [],
  nextCursor: string | null = null,
): BoardColumn => ({
  stage,
  count: items.length,
  countCapped: false,
  items,
  nextCursor,
});

export const boardOf = (...columns: BoardColumn[]): ApplicationBoard => {
  const stages = [
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
    'PROBATION',
  ] as const;
  return {
    columns: stages.map(
      (stage) => columns.find((item) => item.stage === stage) ?? column(stage),
    ),
  };
};
