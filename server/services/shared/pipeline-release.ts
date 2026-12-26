import { BOARD_ACTIONS } from '../../../lib/application-actions';
import { isHrStage } from '../../../lib/candidate-options';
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

function isReleased(action: PipelineAction): action is ReleasedAction {
  return (BOARD_ACTIONS as readonly PipelineAction[]).includes(action);
}

export function offeredOnBoard(
  auth: AuthContext,
  action: PipelineAction,
  stage: Stage,
) {
  return (
    action !== 'REJECT' ||
    !isHrStage(stage) ||
    hasAnyGrant(auth, 'application.reject.recruiting')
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

export const polygraphStagePlan = (
  state: ApplicationState,
  action: Extract<PipelineAction, 'POLYGRAPH_CONFIRM' | 'POLYGRAPH_REJECT'>,
  context: MachineContext,
  expectedVersion: number,
): TransitionPlan => plan(state, action, context, expectedVersion);

export function releasedActions(
  state: ApplicationState,
  context: MachineContext,
) {
  return availableActions(state, context).flatMap(
    ({ action, ...rest }): (AvailableAction & { action: ReleasedAction })[] =>
      isReleased(action) ? [{ action, ...rest }] : [],
  );
}

export function releasedBlocked(
  state: ApplicationState,
  context: MachineContext,
) {
  return blockedActions(state, context).filter(({ action }) =>
    isReleased(action),
  );
}
