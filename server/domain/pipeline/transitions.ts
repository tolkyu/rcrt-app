import type { PermissionCode } from '../../authz/permissions';
import type { Stage } from '../../authz/types';

export const PIPELINE_ACTIONS = [
  'ADD_TO_VACANCY',
  'REJECT',
  'WITHDRAW',
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_ACCEPT',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
] as const;
export type PipelineAction = (typeof PIPELINE_ACTIONS)[number];

export type ApplicationSourceType = 'DIRECT' | 'POSITION' | 'ROUTED';
export type ClosingStage = 'REJECTED' | 'WITHDRAWN';
export type PipelinePermission =
  | PermissionCode
  | 'application.tl_decision'
  | 'application.tl_decision.on_behalf'
  | 'application.reject.undo';

export interface PipelineTransition {
  readonly id:
    'T01' | 'T04' | 'T05' | 'T06' | 'T07' | 'T23' | 'T24' | 'T25' | 'T29';
  readonly from: readonly (Stage | null)[];
  readonly to: Stage | 'CLOSED_FROM_STAGE';
  readonly permission: PipelinePermission;
  readonly onBehalfPermission?: PipelinePermission;
  readonly requiredData: readonly string[];
  readonly commentRequired?: 'REASON' | '7D';
}

export const PIPELINE_TRANSITIONS = {
  ADD_TO_VACANCY: {
    id: 'T01',
    from: [null],
    to: 'NEW',
    permission: 'application.create',
    sourceType: 'DIRECT',
    requiredData: ['candidateId', 'vacancyId'],
  },
  REJECT: {
    id: 'T23',
    from: ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL'],
    to: 'REJECTED',
    permission: 'application.reject.recruiting',
    requiredData: ['reasonCode'],
    commentRequired: 'REASON',
  },
  WITHDRAW: {
    id: 'T24',
    from: ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL'],
    to: 'WITHDRAWN',
    permission: 'application.withdraw',
    requiredData: [],
  },
  START_SCREENING: {
    id: 'T04',
    from: ['NEW'],
    to: 'IN_WORK',
    permission: 'application.move.in_work',
    requiredData: ['scheduledAt'],
  },
  SUBMIT_TO_TL: {
    id: 'T05',
    from: ['IN_WORK'],
    to: 'SUBMITTED_TO_TL',
    permission: 'application.move.submitted_to_tl',
    requiredData: ['meetUrl', 'screeningNotes', 'tlSummary'],
  },
  TL_ACCEPT: {
    id: 'T06',
    from: ['SUBMITTED_TO_TL'],
    to: 'SUBMITTED_TO_TL',
    permission: 'application.tl_decision',
    onBehalfPermission: 'application.tl_decision.on_behalf',
    requiredData: [],
  },
  TL_DECLINE: {
    id: 'T07',
    from: ['SUBMITTED_TO_TL'],
    to: 'REJECTED',
    permission: 'application.tl_decision',
    onBehalfPermission: 'application.tl_decision.on_behalf',
    requiredData: ['reasonCode'],
    commentRequired: 'REASON',
  },
  MOVE_BACK: {
    id: 'T25',
    from: ['SUBMITTED_TO_TL'],
    to: 'IN_WORK',
    permission: 'application.move_back.recruiting',
    requiredData: ['comment'],
  },
  UNDO_REJECT: {
    id: 'T29',
    from: ['REJECTED'],
    to: 'CLOSED_FROM_STAGE',
    permission: 'application.reject.undo',
    requiredData: [],
    commentRequired: '7D',
  },
} as const satisfies Record<
  PipelineAction,
  PipelineTransition & { readonly sourceType?: ApplicationSourceType }
>;

export type CloseAction = Extract<PipelineAction, 'REJECT' | 'WITHDRAW'>;

export function transitionFor<A extends PipelineAction>(
  action: A,
  from: Stage | null,
): (typeof PIPELINE_TRANSITIONS)[A] | null {
  const transition = PIPELINE_TRANSITIONS[action];
  const sources: readonly (Stage | null)[] = transition.from;
  return sources.includes(from) ? transition : null;
}
