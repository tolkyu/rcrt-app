import type { Clock } from '../clock';
import {
  hasStarted,
  type PolygraphAttemptFacts,
  type PolygraphStatus,
} from './attempt';

export type PolygraphState =
  | 'UNASSIGNED'
  | 'ASSIGNED'
  | 'SCHEDULED'
  | 'AWAITING_RESULT'
  | 'NEEDS_NEW_TIME'
  | 'AWAITING_REVIEW'
  | 'RETURNED'
  | 'DECIDED'
  | 'CANCELLED';

const STATES: Record<
  Exclude<PolygraphStatus, 'SCHEDULED' | 'RESULT_RETURNED'>,
  PolygraphState
> = {
  UNASSIGNED: 'UNASSIGNED',
  ASSIGNED: 'ASSIGNED',
  NO_SHOW: 'NEEDS_NEW_TIME',
  PENDING_REVIEW: 'AWAITING_REVIEW',
  PASSED: 'DECIDED',
  FAILED: 'DECIDED',
  NOT_CONFIRMED: 'DECIDED',
  CANCELLED: 'CANCELLED',
};

export function polygraphState(
  attempt: Pick<PolygraphAttemptFacts, 'status' | 'session'>,
  restricted: boolean,
  clock: Clock,
): PolygraphState {
  const { status, session } = attempt;
  if (status === 'RESULT_RETURNED')
    return restricted ? 'RETURNED' : 'AWAITING_RESULT';
  if (status === 'SCHEDULED')
    return session && hasStarted(session, clock.now())
      ? 'AWAITING_RESULT'
      : 'SCHEDULED';
  return STATES[status];
}
