import type { POLYGRAPH_STATES } from '../../../lib/polygraph-options';
import type { Clock } from '../clock';
import type { PolygraphAttemptFacts, PolygraphStatus } from './attempt';

export type PolygraphState = (typeof POLYGRAPH_STATES)[number];

const STATE_OF: Record<
  Exclude<PolygraphStatus, 'SCHEDULED'>,
  PolygraphState
> = {
  UNASSIGNED: 'UNASSIGNED',
  ASSIGNED: 'ASSIGNED',
  NO_SHOW: 'NEEDS_NEW_TIME',
  PENDING_REVIEW: 'AWAITING_REVIEW',
  RESULT_RETURNED: 'RETURNED',
  PASSED: 'DECIDED',
  FAILED: 'DECIDED',
  NOT_CONFIRMED: 'DECIDED',
  CANCELLED: 'CANCELLED',
};

export function polygraphState(
  {
    status,
    scheduledAt,
  }: Pick<PolygraphAttemptFacts, 'status' | 'scheduledAt'>,
  clock: Clock,
  canReadReturn: boolean,
): PolygraphState {
  if (status === 'RESULT_RETURNED' && !canReadReturn) return 'AWAITING_RESULT';
  if (status !== 'SCHEDULED') return STATE_OF[status];
  return scheduledAt && scheduledAt.getTime() > clock.now().getTime()
    ? 'SCHEDULED'
    : 'AWAITING_RESULT';
}
