import type { PermissionCode } from '../../authz/permissions';
import type { Stage } from '../../authz/types';

export const PIPELINE_ACTIONS = [
  'ADD_TO_VACANCY',
  'REJECT',
  'WITHDRAW',
] as const;
export type PipelineAction = (typeof PIPELINE_ACTIONS)[number];

export type ApplicationSourceType = 'DIRECT' | 'POSITION' | 'ROUTED';
export type ClosingStage = 'REJECTED' | 'WITHDRAWN';

export interface PipelineTransition {
  readonly id: 'T01' | 'T23' | 'T24';
  readonly from: readonly (Stage | null)[];
  readonly to: Stage | ClosingStage;
  readonly permission: PermissionCode;
}

export const PIPELINE_TRANSITIONS = {
  ADD_TO_VACANCY: {
    id: 'T01',
    from: [null],
    to: 'NEW',
    permission: 'application.create',
    sourceType: 'DIRECT',
  },
  REJECT: {
    id: 'T23',
    from: ['NEW'],
    to: 'REJECTED',
    permission: 'application.reject.recruiting',
  },
  WITHDRAW: {
    id: 'T24',
    from: ['NEW'],
    to: 'WITHDRAWN',
    permission: 'application.withdraw',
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
