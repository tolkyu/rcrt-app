import type { PermissionCode } from '../../authz/permissions';
import type { Stage } from '../../authz/types';

export const PIPELINE_ACTIONS = ['ADD_TO_VACANCY'] as const;
export type PipelineAction = (typeof PIPELINE_ACTIONS)[number];

export type ApplicationSourceType = 'DIRECT' | 'POSITION' | 'ROUTED';

export interface PipelineTransition {
  readonly id: 'T01';
  readonly from: readonly (Stage | null)[];
  readonly to: Stage;
  readonly permission: PermissionCode;
  readonly sourceType: ApplicationSourceType;
}

export const PIPELINE_TRANSITIONS: Readonly<
  Record<PipelineAction, PipelineTransition>
> = {
  ADD_TO_VACANCY: {
    id: 'T01',
    from: [null],
    to: 'NEW',
    permission: 'application.create',
    sourceType: 'DIRECT',
  },
};

export function transitionFor(
  action: PipelineAction,
  from: Stage | null,
): PipelineTransition | null {
  const transition = PIPELINE_TRANSITIONS[action];
  return transition.from.includes(from) ? transition : null;
}

export const availableActions = (from: Stage | null): PipelineAction[] =>
  PIPELINE_ACTIONS.filter((action) => transitionFor(action, from) !== null);
