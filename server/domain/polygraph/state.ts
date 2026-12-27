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

export function polygraphCalendarStatus(
  status: PolygraphStatus,
): 'SCHEDULED' | 'NO_SHOW_CANDIDATE' | 'COMPLETED' {
  switch (status) {
    case 'SCHEDULED':
      return 'SCHEDULED';
    case 'NO_SHOW':
      return 'NO_SHOW_CANDIDATE';
    case 'PENDING_REVIEW':
    case 'RESULT_RETURNED':
    case 'PASSED':
    case 'FAILED':
    case 'NOT_CONFIRMED':
      return 'COMPLETED';
    case 'UNASSIGNED':
    case 'ASSIGNED':
    case 'CANCELLED':
      throw new Error('Polygraph attempt has no calendar event');
    default: {
      const unknown: never = status;
      return unknown;
    }
  }
}
