import type { BoardInterviewButton } from '@/lib/application-board';
import type { PipelineFormKind } from '@/lib/application-pipeline';
import type { CloseKind } from '@/lib/candidate-close';
import type { BoardCard } from '@/lib/schemas/application-board';

export type BoardActionKind =
  | Exclude<PipelineFormKind, 'undo' | 'forceMove'>
  | BoardInterviewButton
  | 'schedule'
  | 'confirmFirstDay'
  | CloseKind;

export interface BoardOpening {
  readonly kind: BoardActionKind;
  readonly card: BoardCard;
  readonly ghost: boolean;
}

export type OpenBoardAction = (
  opening: BoardOpening,
  wanted?: () => boolean,
) => Promise<boolean>;
