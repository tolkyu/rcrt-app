import { BOARD_ACTIONS } from '../../../lib/application-actions';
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

const LATER_STAGES: readonly Stage[] = ['TL_INTERVIEW', 'POLYGRAPH'];
const HELD_SOURCES: Partial<Record<PipelineAction, readonly Stage[]>> = {
  REJECT: LATER_STAGES,
  WITHDRAW: LATER_STAGES,
  MOVE_BACK: LATER_STAGES,
};

function isReleased(
  action: PipelineAction,
  stage: Stage | null,
): action is ReleasedAction {
  return (
    (BOARD_ACTIONS as readonly PipelineAction[]).includes(action) &&
    !(stage !== null && HELD_SOURCES[action]?.includes(stage))
  );
}

export function releasedTransitionFor(
  action: PipelineAction,
  stage: Stage | null,
) {
  return isReleased(action, stage) ? transitionFor(action, stage) : null;
}

export function releasedPlan(
  state: ApplicationState,
  call: PipelineCall,
  context: MachineContext,
  expectedVersion: number,
): TransitionPlan {
  const action = typeof call === 'string' ? call : call.action;
  return plan(
    isReleased(action, state.stage) ? state : { ...state, stage: null },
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
      isReleased(action, state.stage) ? [{ action, ...rest }] : [],
  );
}

export function releasedBlocked(
  state: ApplicationState,
  context: MachineContext,
) {
  return blockedActions(state, context).filter(({ action }) =>
    isReleased(action, state.stage),
  );
}
