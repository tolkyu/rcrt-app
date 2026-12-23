import { BOARD_ACTIONS } from '../../../lib/application-actions';
import { hasAnyGrant } from '../../authz/can';
import type { AuthContext } from '../../authz/context';
import type { Stage } from '../../authz/types';
import {
  availableActions,
  blockedActions,
  plan,
  type ApplicationState,
  type AvailableAction,
  type MachineContext,
  type PipelineCall,
  type TransitionPlan,
} from '../../domain/pipeline/machine';
import {
  transitionFor,
  type PipelineAction,
} from '../../domain/pipeline/transitions';

type ReleasedAction = (typeof BOARD_ACTIONS)[number];

const UNOFFERED_SOURCES: Partial<Record<PipelineAction, readonly Stage[]>> = {
  MOVE_BACK: ['TL_INTERVIEW', 'POLYGRAPH'],
};

function isReleased(action: PipelineAction): action is ReleasedAction {
  return (BOARD_ACTIONS as readonly PipelineAction[]).includes(action);
}

const isOffered = (action: PipelineAction, stage: Stage | null) =>
  !(stage && UNOFFERED_SOURCES[action]?.includes(stage));

export function offersReject(auth: AuthContext, stage: Stage) {
  return (
    stage !== 'POLYGRAPH' || hasAnyGrant(auth, 'application.reject.recruiting')
  );
}

export function releasedTransitionFor(
  action: PipelineAction,
  stage: Stage | null,
) {
  return isReleased(action) ? transitionFor(action, stage) : null;
}

export function releasedPlan(
  state: ApplicationState,
  call: PipelineCall,
  context: MachineContext,
  expectedVersion: number,
): TransitionPlan {
  const action = typeof call === 'string' ? call : call.action;
  return plan(
    isReleased(action) ? state : { ...state, stage: null },
    call,
    context,
    expectedVersion,
  );
}

export function releasedActions(
  state: ApplicationState,
  context: MachineContext,
) {
  return availableActions(state, context).flatMap(
    ({ action, ...rest }): (AvailableAction & { action: ReleasedAction })[] =>
      isReleased(action) && isOffered(action, state.stage)
        ? [{ action, ...rest }]
        : [],
  );
}

export function releasedBlocked(
  state: ApplicationState,
  context: MachineContext,
) {
  return blockedActions(state, context).filter(
    ({ action }) => isReleased(action) && isOffered(action, state.stage),
  );
}
