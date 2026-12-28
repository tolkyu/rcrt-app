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
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
  'CHANGE_SCREENING',
  'INTERVIEW_UPDATE',
  'REQUEST_RESCHEDULE',
  'CONFIRM_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
  'MARK_NO_SHOW',
  'POLYGRAPH_CONFIRM',
  'POLYGRAPH_REJECT',
] as const;
export type PipelineAction = (typeof PIPELINE_ACTIONS)[number];

export type InterviewAction =
  | 'CHANGE_SCREENING'
  | 'INTERVIEW_UPDATE'
  | 'REQUEST_RESCHEDULE'
  | 'CONFIRM_RESCHEDULE'
  | 'COUNTER_PROPOSE'
  | 'TL_CONFIRM_COUNTER'
  | 'MARK_NO_SHOW';

export type ApplicationSourceType = 'DIRECT' | 'POSITION' | 'ROUTED';
export type ClosingStage = 'REJECTED' | 'WITHDRAWN';
export type PipelinePermission =
  | PermissionCode
  | 'application.tl_decision'
  | 'application.tl_decision.on_behalf'
  | 'application.reject.undo';

export interface PipelineTransition {
  readonly id:
    | 'T01'
    | 'T04'
    | 'T05'
    | 'T06'
    | 'T07'
    | 'T08'
    | 'T09'
    | 'T10'
    | 'T14'
    | 'T14d'
    | 'T23'
    | 'T24'
    | 'T25'
    | 'T29'
    | 'IN_PLACE';
  readonly from: readonly (Stage | null)[];
  readonly to: Stage | 'CLOSED_FROM_STAGE';
  readonly permission: PipelinePermission;
  readonly permissionFrom?: Partial<Record<Stage, PipelinePermission>>;
  readonly toFrom?: Partial<Record<Stage, Stage>>;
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
    from: [
      'NEW',
      'IN_WORK',
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
    ],
    to: 'REJECTED',
    permission: 'application.reject.recruiting',
    permissionFrom: {
      POLYGRAPH: 'application.reject.hr',
      OFFER: 'application.reject.hr',
    },
    requiredData: ['reasonCode'],
    commentRequired: 'REASON',
  },
  WITHDRAW: {
    id: 'T24',
    from: [
      'NEW',
      'IN_WORK',
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
    ],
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
    from: ['SUBMITTED_TO_TL', 'TL_INTERVIEW', 'POLYGRAPH', 'OFFER'],
    to: 'IN_WORK',
    toFrom: {
      TL_INTERVIEW: 'SUBMITTED_TO_TL',
      POLYGRAPH: 'TL_INTERVIEW',
      OFFER: 'POLYGRAPH',
    },
    permission: 'application.move_back.recruiting',
    permissionFrom: {
      POLYGRAPH: 'application.move_back.hr',
      OFFER: 'application.move_back.hr',
    },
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
  SCHEDULE_TL_INTERVIEW: {
    id: 'T08',
    from: ['SUBMITTED_TO_TL'],
    to: 'TL_INTERVIEW',
    permission: 'application.move.tl_interview',
    requiredData: ['scheduledAt', 'meetUrl'],
  },
  TL_INTERVIEW_PASS: {
    id: 'T09',
    from: ['TL_INTERVIEW'],
    to: 'POLYGRAPH',
    permission: 'application.move.polygraph',
    requiredData: ['feedback'],
  },
  TL_INTERVIEW_REJECT: {
    id: 'T10',
    from: ['TL_INTERVIEW'],
    to: 'REJECTED',
    permission: 'application.interview.reject',
    requiredData: ['reasonCode', 'feedback'],
  },
  POLYGRAPH_CONFIRM: {
    id: 'T14',
    from: ['POLYGRAPH'],
    to: 'OFFER',
    permission: 'polygraph.review',
    requiredData: [],
  },
  POLYGRAPH_REJECT: {
    id: 'T14d',
    from: ['POLYGRAPH'],
    to: 'REJECTED',
    permission: 'polygraph.review',
    requiredData: ['reasonCode', 'comment'],
    commentRequired: 'REASON',
  },
  CHANGE_SCREENING: {
    id: 'IN_PLACE',
    from: ['IN_WORK'],
    to: 'IN_WORK',
    permission: 'application.interview.manage',
    requiredData: [],
  },
  INTERVIEW_UPDATE: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.manage',
    requiredData: [],
  },
  REQUEST_RESCHEDULE: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.reschedule_request',
    requiredData: ['slots', 'comment'],
  },
  CONFIRM_RESCHEDULE: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.manage',
    requiredData: ['slotIndex'],
  },
  COUNTER_PROPOSE: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.manage',
    requiredData: ['slots', 'comment'],
  },
  TL_CONFIRM_COUNTER: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.reschedule_request',
    requiredData: ['slotIndex'],
  },
  MARK_NO_SHOW: {
    id: 'IN_PLACE',
    from: ['TL_INTERVIEW'],
    to: 'TL_INTERVIEW',
    permission: 'application.interview.manage',
    requiredData: ['who'],
  },
} as const satisfies Record<
  PipelineAction,
  PipelineTransition & { readonly sourceType?: ApplicationSourceType }
>;

export const PROBATION_TRANSITIONS = {
  confirmFirstDay: { from: ['OFFER'], to: 'PROBATION' },
  noShow: { from: ['OFFER'], to: 'REJECTED' },
  pass: { from: ['PROBATION'], to: 'PROBATION_PASSED' },
  fail: { from: ['PROBATION'], to: 'PROBATION_FAILED' },
  undo: {
    from: ['PROBATION_PASSED', 'PROBATION_FAILED'],
    to: 'PROBATION',
  },
} as const satisfies Record<
  string,
  { readonly from: readonly Stage[]; readonly to: Stage }
>;

export const probationMovesFrom = (
  type: keyof typeof PROBATION_TRANSITIONS,
  stage: Stage,
): boolean =>
  (PROBATION_TRANSITIONS[type].from as readonly Stage[]).includes(stage);

export type CloseAction = Extract<PipelineAction, 'REJECT' | 'WITHDRAW'>;

export const moveBackTarget = (from: Stage): Stage | null =>
  transitionFor('MOVE_BACK', from)
    ? ((PIPELINE_TRANSITIONS.MOVE_BACK.toFrom as Partial<Record<Stage, Stage>>)[
        from
      ] ?? PIPELINE_TRANSITIONS.MOVE_BACK.to)
    : null;

export function transitionFor<A extends PipelineAction>(
  action: A,
  from: Stage | null,
): (typeof PIPELINE_TRANSITIONS)[A] | null {
  const transition = PIPELINE_TRANSITIONS[action];
  const sources: readonly (Stage | null)[] = transition.from;
  return sources.includes(from) ? transition : null;
}
