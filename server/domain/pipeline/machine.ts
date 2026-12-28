import {
  BLOCKED_ACTIONS,
  type BlockReasonCode,
} from '../../../lib/application-actions';
import type { Stage, VacancyStatus } from '../../authz/types';
import type { PolygraphOutcome, PolygraphStatus } from '../polygraph/attempt';
import {
  PIPELINE_ACTIONS,
  PIPELINE_TRANSITIONS,
  transitionFor,
  type InterviewAction,
  type PipelineAction,
  type PipelinePermission,
  type PipelineTransition,
} from './transitions';
import {
  undoDecision,
  type UndoFacts,
  type UndoPolicy,
  type UndoDecision,
} from './undo';
import { vacancyPolicy } from './vacancy-policy';
import type {
  INTERVIEW_KINDS,
  INTERVIEW_STATUSES,
  PENDING_RESCHEDULE_STATUSES,
  RESCHEDULE_CLOSED_REASONS,
} from '../../../lib/interview-options';

export interface InterviewFacts {
  readonly kind: (typeof INTERVIEW_KINDS)[number];
  readonly status: (typeof INTERVIEW_STATUSES)[number];
  readonly scheduledAt: Date;
  readonly pending: (typeof PENDING_RESCHEDULE_STATUSES)[number] | null;
}

type SlotAction =
  | 'REQUEST_RESCHEDULE'
  | 'CONFIRM_RESCHEDULE'
  | 'COUNTER_PROPOSE'
  | 'TL_CONFIRM_COUNTER';

export interface TimedInputs extends Record<
  SlotAction,
  { readonly slotsAt: readonly Date[] }
> {
  readonly SCHEDULE_TL_INTERVIEW: { readonly scheduledAt: Date };
  readonly INTERVIEW_UPDATE: { readonly scheduledAt: Date | null };
}

type TimedAction = keyof TimedInputs;

export type PipelineCall =
  | Exclude<PipelineAction, TimedAction>
  | {
      [A in TimedAction]: {
        readonly action: A;
        readonly input: TimedInputs[A];
      };
    }[TimedAction];

interface ActionInput {
  readonly scheduledAt?: Date | null;
  readonly slotsAt?: readonly Date[];
}

const REQUIRED_INPUT: Record<TimedAction, keyof ActionInput> = {
  SCHEDULE_TL_INTERVIEW: 'scheduledAt',
  INTERVIEW_UPDATE: 'scheduledAt',
  REQUEST_RESCHEDULE: 'slotsAt',
  CONFIRM_RESCHEDULE: 'slotsAt',
  COUNTER_PROPOSE: 'slotsAt',
  TL_CONFIRM_COUNTER: 'slotsAt',
};

const isTimedAction = (action: PipelineAction): action is TimedAction =>
  action in REQUIRED_INPUT;

function inputMissing(
  action: PipelineAction,
  input: ActionInput | undefined,
): boolean {
  if (!isTimedAction(action)) return false;
  const value = input?.[REQUIRED_INPUT[action]];
  if (value === undefined) return true;
  return REQUIRED_INPUT[action] === 'slotsAt' && !input?.slotsAt?.length;
}

export interface PolygraphReviewFacts {
  readonly status: PolygraphStatus;
  readonly outcome: PolygraphOutcome | null;
}

export interface ApplicationState {
  readonly polygraph?: PolygraphReviewFacts | null;
  readonly interview?: InterviewFacts | null;
  readonly stage: Stage | null;
  readonly version: number;
  readonly vacancyStatus: VacancyStatus;
  readonly teamLeadId: string | null;
  readonly vacancyTeamLeadId: string | null;
  readonly tlDecision: 'PENDING' | 'ACCEPTED' | null;
  readonly meetUrl: string | null;
  readonly undo: UndoFacts | null;
  readonly systemRejection: boolean;
  readonly activeInGroup: boolean;
  readonly vacancyDeleted: boolean;
}

export interface MachineContext {
  readonly actorId: string;
  readonly permissions: ReadonlySet<PipelinePermission>;
  readonly rolePermissions?: ReadonlySet<PipelinePermission>;
  readonly clock: { now(): Date };
  readonly undoPolicy: UndoPolicy;
  readonly canUndoClose: boolean;
}

export type TransitionRefusal =
  | 'FORBIDDEN'
  | 'STALE_STATE'
  | 'INVALID_TRANSITION'
  | 'VACANCY_ON_HOLD'
  | 'VACANCY_NOT_OPEN'
  | 'VACANCY_HAS_NO_TEAM_LEAD'
  | 'MEET_LINK_REQUIRED'
  | 'TL_DECISION_NOT_PENDING'
  | 'ACTIVE_APPLICATION_IN_GROUP'
  | 'TL_NOT_ACCEPTED'
  | 'INTERVIEW_NOT_HELD'
  | 'INTERVIEW_ALREADY_STARTED'
  | 'INTERVIEW_NOT_STARTED'
  | 'NO_RESCHEDULE_PENDING'
  | 'TIME_IN_PAST'
  | 'SLOT_IN_PAST'
  | 'INPUT_REQUIRED'
  | 'PROBATION_IMMUTABLE'
  | Extract<UndoDecision, { ok: false }>['code'];

export interface AvailableAction {
  readonly action: PipelineAction;
  readonly to: Stage;
  readonly onBehalf: boolean;
  readonly undo: Extract<UndoDecision, { ok: true }> | null;
}

type ClosingReason = Extract<
  (typeof RESCHEDULE_CLOSED_REASONS)[number],
  'CLOSED' | 'NO_SHOW'
>;

const CLOSES_REQUEST: Partial<Record<PipelineAction, ClosingReason>> = {
  TL_INTERVIEW_PASS: 'CLOSED',
  TL_INTERVIEW_REJECT: 'CLOSED',
  MARK_NO_SHOW: 'NO_SHOW',
};

export type TransitionPlan =
  | ({
      readonly ok: true;
      readonly closesRequest?: ClosingReason;
    } & AvailableAction)
  | { readonly ok: false; readonly code: TransitionRefusal };

const TEAM_LEAD_STAGES: readonly Stage[] = [
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
];

export const hasTeamLead = (stage: Stage) => TEAM_LEAD_STAGES.includes(stage);

export function isOnBehalf(
  state: { readonly teamLeadId: string | null },
  actorId: string,
): boolean {
  return state.teamLeadId !== actorId;
}

function permitted(
  action: PipelineAction,
  state: ApplicationState,
  context: MachineContext,
): boolean {
  if (action === 'UNDO_REJECT')
    return (
      context.permissions.has('application.reject.undo') ||
      (state.undo !== null &&
        state.undo.closedBy === context.actorId &&
        context.canUndoClose)
    );
  const row: PipelineTransition = PIPELINE_TRANSITIONS[action];
  if (row.onBehalfPermission && isOnBehalf(state, context.actorId))
    return context.permissions.has(row.onBehalfPermission);
  const override = state.stage && row.permissionFrom?.[state.stage];
  return context.permissions.has(override || row.permission);
}

const ADVANCING: readonly PipelineAction[] = [
  'ADD_TO_VACANCY',
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_ACCEPT',
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'POLYGRAPH_CONFIRM',
];

const TEAM_LEAD_ACTIONS: readonly PipelineAction[] = [
  'TL_ACCEPT',
  'TL_DECLINE',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
];

const INTERVIEW_ACTIONS: readonly InterviewAction[] = [
  'CHANGE_SCREENING',
  'INTERVIEW_UPDATE',
  'REQUEST_RESCHEDULE',
  'CONFIRM_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
  'MARK_NO_SHOW',
];

const isInterviewAction = (action: PipelineAction): action is InterviewAction =>
  (INTERVIEW_ACTIONS as readonly PipelineAction[]).includes(action);

function vacancyRefusal(
  action: PipelineAction,
  state: ApplicationState,
): TransitionRefusal | null {
  const policy = vacancyPolicy(state.vacancyStatus);
  if (ADVANCING.includes(action)) {
    if (state.vacancyStatus === 'ON_HOLD' && action !== 'ADD_TO_VACANCY')
      return 'VACANCY_ON_HOLD';
    if (!policy.advance || state.vacancyDeleted) return 'VACANCY_NOT_OPEN';
  }
  if (
    isInterviewAction(action) &&
    action !== 'MARK_NO_SHOW' &&
    (!policy.changeInterview || state.vacancyDeleted)
  )
    return 'VACANCY_NOT_OPEN';
  if (action === 'MOVE_BACK' && !policy.moveBack) return 'VACANCY_NOT_OPEN';
  return null;
}

function interviewRefusal(
  action: InterviewAction,
  interview: InterviewFacts | null,
  now: Date,
  input: ActionInput | undefined,
): TransitionRefusal | null {
  const past = (at: Date | null | undefined) =>
    !!at && at.getTime() <= now.getTime();
  const pastSlot = () => input?.slotsAt?.some(past) ?? false;
  if (action === 'CHANGE_SCREENING')
    return interview?.kind === 'SCREENING' && interview.status === 'SCHEDULED'
      ? null
      : 'INVALID_TRANSITION';
  const current = interview?.kind === 'TL_INTERVIEW' ? interview : null;
  const open =
    current?.status === 'SCHEDULED' || current?.status === 'RESCHEDULE_PENDING';
  const pending = open ? current.pending : null;
  const started = current !== null && past(current.scheduledAt);
  switch (action) {
    case 'INTERVIEW_UPDATE': {
      const noShow =
        current?.status === 'NO_SHOW_CANDIDATE' ||
        current?.status === 'NO_SHOW_TL';
      if (!open && !noShow) return 'INVALID_TRANSITION';
      if (open && started) return 'INTERVIEW_ALREADY_STARTED';
      if (noShow && input && !input.scheduledAt) return 'TIME_IN_PAST';
      return past(input?.scheduledAt) ? 'TIME_IN_PAST' : null;
    }
    case 'REQUEST_RESCHEDULE':
      if (!open) return 'INVALID_TRANSITION';
      if (started) return 'INTERVIEW_ALREADY_STARTED';
      if (pending === 'PENDING_RECRUITER') return 'INVALID_TRANSITION';
      return pastSlot() ? 'TIME_IN_PAST' : null;
    case 'CONFIRM_RESCHEDULE':
      if (pending !== 'PENDING_RECRUITER') return 'NO_RESCHEDULE_PENDING';
      return pastSlot() ? 'SLOT_IN_PAST' : null;
    case 'COUNTER_PROPOSE':
      if (pending !== 'PENDING_RECRUITER') return 'NO_RESCHEDULE_PENDING';
      return pastSlot() ? 'TIME_IN_PAST' : null;
    case 'TL_CONFIRM_COUNTER':
      if (pending !== 'PENDING_TL') return 'NO_RESCHEDULE_PENDING';
      return pastSlot() ? 'SLOT_IN_PAST' : null;
    case 'MARK_NO_SHOW':
      if (!open) return 'INVALID_TRANSITION';
      return started ? null : 'INTERVIEW_NOT_STARTED';
  }
}

function stageRefusal(
  action: PipelineAction,
  state: ApplicationState,
  now: Date,
  input: ActionInput | undefined,
): TransitionRefusal | null {
  if (isInterviewAction(action))
    return interviewRefusal(action, state.interview ?? null, now, input);
  if (action === 'POLYGRAPH_CONFIRM') {
    const passed =
      state.polygraph?.status === 'PENDING_REVIEW' &&
      state.polygraph.outcome === 'PASS';
    if (!passed) return 'INVALID_TRANSITION';
  }
  if (action === 'POLYGRAPH_REJECT') {
    const status = state.polygraph?.status;
    if (status !== 'FAILED' && status !== 'NOT_CONFIRMED')
      return 'INVALID_TRANSITION';
  }
  if (action === 'SCHEDULE_TL_INTERVIEW') {
    if (state.tlDecision !== 'ACCEPTED') return 'TL_NOT_ACCEPTED';
    if (state.teamLeadId === null) return 'VACANCY_HAS_NO_TEAM_LEAD';
    if (input?.scheduledAt && input.scheduledAt.getTime() <= now.getTime())
      return 'TIME_IN_PAST';
  }
  if (action === 'TL_INTERVIEW_PASS' || action === 'TL_INTERVIEW_REJECT') {
    const held =
      state.interview?.kind === 'TL_INTERVIEW' &&
      (state.interview.status === 'SCHEDULED' ||
        state.interview.status === 'RESCHEDULE_PENDING') &&
      state.interview.scheduledAt.getTime() <= now.getTime();
    if (!held) return 'INTERVIEW_NOT_HELD';
  }
  return null;
}

function evaluate(
  state: ApplicationState,
  action: PipelineAction,
  context: MachineContext,
  expectedVersion: number,
  write: { readonly input: ActionInput | undefined } | null,
): TransitionPlan {
  if (!permitted(action, state, context))
    return { ok: false, code: 'FORBIDDEN' };
  if (state.version !== expectedVersion)
    return { ok: false, code: 'STALE_STATE' };
  const row: PipelineTransition | null = transitionFor(action, state.stage);
  if (row === null)
    return {
      ok: false,
      code:
        action === 'MOVE_BACK' && state.stage === 'PROBATION'
          ? 'PROBATION_IMMUTABLE'
          : 'INVALID_TRANSITION',
    };
  const refusal =
    vacancyRefusal(action, state) ??
    (write && inputMissing(action, write.input) ? 'INPUT_REQUIRED' : null) ??
    stageRefusal(action, state, context.clock.now(), write?.input);
  if (refusal) return { ok: false, code: refusal };
  if (action === 'SUBMIT_TO_TL') {
    if (state.vacancyTeamLeadId === null)
      return { ok: false, code: 'VACANCY_HAS_NO_TEAM_LEAD' };
    if (!state.meetUrl) return { ok: false, code: 'MEET_LINK_REQUIRED' };
  }
  if (
    (action === 'TL_ACCEPT' || action === 'TL_DECLINE') &&
    state.tlDecision !== 'PENDING'
  )
    return { ok: false, code: 'TL_DECISION_NOT_PENDING' };
  if (action === 'ADD_TO_VACANCY' && state.activeInGroup)
    return { ok: false, code: 'ACTIVE_APPLICATION_IN_GROUP' };
  if (action === 'UNDO_REJECT') {
    if (state.undo === null || state.systemRejection)
      return { ok: false, code: 'UNDO_NOT_AVAILABLE' };
    const undo = undoDecision(
      state.undo,
      {
        id: context.actorId,
        canUndo7d: context.permissions.has('application.reject.undo'),
        canClose: context.canUndoClose,
      },
      context.clock.now(),
      context.undoPolicy,
    );
    if (!undo.ok) return undo;
    if (state.vacancyStatus === 'CANCELLED' || state.vacancyDeleted)
      return { ok: false, code: 'VACANCY_NOT_OPEN' };
    if (state.activeInGroup)
      return { ok: false, code: 'ACTIVE_APPLICATION_IN_GROUP' };
    if (state.undo.closedFromStage === null)
      return { ok: false, code: 'UNDO_NOT_AVAILABLE' };
    if (
      hasTeamLead(state.undo.closedFromStage) &&
      state.vacancyTeamLeadId === null
    )
      return { ok: false, code: 'VACANCY_HAS_NO_TEAM_LEAD' };
    return {
      ok: true,
      action,
      to: state.undo.closedFromStage,
      onBehalf: false,
      undo,
    };
  }
  if (row.to === 'CLOSED_FROM_STAGE')
    return { ok: false, code: 'INVALID_TRANSITION' };
  const closesRequest = state.interview?.pending
    ? CLOSES_REQUEST[action]
    : undefined;
  return {
    ok: true,
    ...(closesRequest && { closesRequest }),
    action,
    to: (state.stage && row.toFrom?.[state.stage]) || row.to,
    onBehalf:
      TEAM_LEAD_ACTIONS.includes(action) && isOnBehalf(state, context.actorId),
    undo: null,
  };
}

export function plan(
  state: ApplicationState,
  call: PipelineCall,
  context: MachineContext,
  expectedVersion: number = state.version,
): TransitionPlan {
  const { action, input } =
    typeof call === 'string' ? { action: call, input: undefined } : call;
  return evaluate(state, action, context, expectedVersion, { input });
}

export function availableActions(
  state: ApplicationState,
  context: MachineContext,
): readonly AvailableAction[] {
  return PIPELINE_ACTIONS.flatMap((action) => {
    const result = evaluate(state, action, context, state.version, null);
    if (!result.ok) return [];
    return [
      {
        action: result.action,
        to: result.to,
        onBehalf: result.onBehalf,
        undo: result.undo,
      },
    ];
  });
}

export type BlockedActionCode = (typeof BLOCKED_ACTIONS)[number];

export interface BlockedAction {
  readonly action: BlockedActionCode;
  readonly reason: BlockReasonCode;
}

const VACANCY_GATED: readonly BlockedActionCode[] = [
  'TL_INTERVIEW_PASS',
  'INTERVIEW_UPDATE',
  'REQUEST_RESCHEDULE',
  'CONFIRM_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
];

const OWNER_ACTIONS: readonly BlockedActionCode[] = [
  'START_SCREENING',
  'SUBMIT_TO_TL',
];

export function blockedActions(
  state: ApplicationState,
  context: MachineContext,
): readonly BlockedAction[] {
  return BLOCKED_ACTIONS.flatMap((action): readonly BlockedAction[] => {
    if (state.stage === null || transitionFor(action, state.stage) === null)
      return [];
    if (action === 'TL_ACCEPT' && state.tlDecision !== 'PENDING') return [];
    if (action === 'SCHEDULE_TL_INTERVIEW' && state.tlDecision !== 'ACCEPTED')
      return [];
    if (
      VACANCY_GATED.includes(action) &&
      !evaluate(
        { ...state, vacancyStatus: 'OPEN', vacancyDeleted: false },
        action,
        context,
        state.version,
        null,
      ).ok
    )
      return [];
    const result = evaluate(state, action, context, state.version, {
      input: undefined,
    });
    if (result.ok) return [];
    if (action === 'UNDO_REJECT')
      return result.code === 'UNDO_WINDOW_EXPIRED' &&
        context.permissions.has('application.reject.undo')
        ? [{ action, reason: result.code }]
        : [];
    switch (result.code) {
      case 'VACANCY_ON_HOLD':
        return [{ action, reason: 'VACANCY_ON_HOLD' }];
      case 'VACANCY_NOT_OPEN':
        return [{ action, reason: 'VACANCY_CLOSED' }];
      case 'VACANCY_HAS_NO_TEAM_LEAD':
        return [{ action, reason: 'NO_TEAM_LEAD' }];
      case 'FORBIDDEN':
        return OWNER_ACTIONS.includes(action) &&
          context.rolePermissions?.has(PIPELINE_TRANSITIONS[action].permission)
          ? [{ action, reason: 'OTHER_OWNER' }]
          : [];
      default:
        return [];
    }
  });
}
