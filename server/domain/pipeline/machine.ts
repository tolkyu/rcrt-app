import {
  BLOCKED_ACTIONS,
  type BlockReasonCode,
} from '../../../lib/application-actions';
import type { Stage, VacancyStatus } from '../../authz/types';
import {
  PIPELINE_ACTIONS,
  PIPELINE_TRANSITIONS,
  transitionFor,
  type PipelineAction,
  type PipelinePermission,
} from './transitions';
import {
  undoDecision,
  type UndoFacts,
  type UndoPolicy,
  type UndoDecision,
} from './undo';

export interface ApplicationState {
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
  | Extract<UndoDecision, { ok: false }>['code'];

export interface AvailableAction {
  readonly action: PipelineAction;
  readonly to: Stage;
  readonly onBehalf: boolean;
  readonly undo: Extract<UndoDecision, { ok: true }> | null;
}

export type TransitionPlan =
  | ({ readonly ok: true } & AvailableAction)
  | { readonly ok: false; readonly code: TransitionRefusal };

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
  const row = PIPELINE_TRANSITIONS[action];
  if ('onBehalfPermission' in row && isOnBehalf(state, context.actorId))
    return context.permissions.has(row.onBehalfPermission);
  return context.permissions.has(row.permission);
}

export function plan(
  state: ApplicationState,
  action: PipelineAction,
  context: MachineContext,
  expectedVersion: number = state.version,
): TransitionPlan {
  if (!permitted(action, state, context))
    return { ok: false, code: 'FORBIDDEN' };
  if (state.version !== expectedVersion)
    return { ok: false, code: 'STALE_STATE' };
  const row = transitionFor(action, state.stage);
  if (row === null) return { ok: false, code: 'INVALID_TRANSITION' };
  if (
    action === 'START_SCREENING' ||
    action === 'SUBMIT_TO_TL' ||
    action === 'TL_ACCEPT' ||
    action === 'ADD_TO_VACANCY'
  ) {
    if (state.vacancyStatus === 'ON_HOLD' && action !== 'ADD_TO_VACANCY')
      return { ok: false, code: 'VACANCY_ON_HOLD' };
    if (state.vacancyStatus !== 'OPEN' || state.vacancyDeleted)
      return { ok: false, code: 'VACANCY_NOT_OPEN' };
  }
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
      state.undo.closedFromStage === 'SUBMITTED_TO_TL' &&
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
  return {
    ok: true,
    action,
    to: row.to,
    onBehalf:
      (action === 'TL_ACCEPT' || action === 'TL_DECLINE') &&
      isOnBehalf(state, context.actorId),
    undo: null,
  };
}

export function availableActions(
  state: ApplicationState,
  context: MachineContext,
): readonly AvailableAction[] {
  return PIPELINE_ACTIONS.flatMap((action) => {
    const result = plan(state, action, context);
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
    const result = plan(state, action, context);
    if (result.ok) return [];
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
