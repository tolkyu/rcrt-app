import {
  OPEN_POLYGRAPH_STATUSES,
  type POLYGRAPH_STATUSES,
  type POLYGRAPH_OUTCOMES,
} from '../../../lib/polygraph-options';

export type PolygraphStatus = (typeof POLYGRAPH_STATUSES)[number];
export type PolygraphOutcome = (typeof POLYGRAPH_OUTCOMES)[number];

export interface PolygraphAttemptFacts {
  readonly status: PolygraphStatus;
  readonly hrUserId: string | null;
  readonly locationId: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly directions: string | null;
  readonly scheduledAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly result: {
    readonly outcome: PolygraphOutcome;
    readonly returnedAt: Date | null;
  } | null;
}

export const isOpenAttempt = (status: PolygraphStatus): boolean =>
  (OPEN_POLYGRAPH_STATUSES as readonly PolygraphStatus[]).includes(status);
