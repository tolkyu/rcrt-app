import type { Stage } from '../../authz/types';

export const REACTIVATION_SOURCE_STAGES: readonly Stage[] = [
  'REJECTED',
  'WITHDRAWN',
  'PROBATION_FAILED',
];

export const canReactivateFrom = (stage: Stage): boolean =>
  REACTIVATION_SOURCE_STAGES.includes(stage);
