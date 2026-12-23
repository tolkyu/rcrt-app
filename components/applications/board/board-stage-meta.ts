import type { BoardStage } from '@/lib/schemas/application-board';

export const STAGE_DOT = {
  NEW: 'bg-(--color-stage-new)',
  IN_WORK: 'bg-(--color-stage-in-work)',
  SUBMITTED_TO_TL: 'bg-(--color-stage-submitted)',
  TL_INTERVIEW: 'bg-(--color-stage-interview)',
  POLYGRAPH: 'bg-(--color-stage-polygraph)',
  OFFER: 'bg-(--color-stage-offer)',
  PROBATION: 'bg-(--color-stage-probation)',
} as const satisfies Record<BoardStage, string>;

export const columnDomId = (stage: BoardStage) => `board-column-${stage}`;
export const columnHeadingId = (stage: BoardStage) => `board-heading-${stage}`;
