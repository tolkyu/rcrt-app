export const POLYGRAPH_STATUSES = [
  'UNASSIGNED',
  'ASSIGNED',
  'SCHEDULED',
  'NO_SHOW',
  'PENDING_REVIEW',
  'RESULT_RETURNED',
  'PASSED',
  'FAILED',
  'NOT_CONFIRMED',
  'CANCELLED',
] as const;
export type PolygraphStatus = (typeof POLYGRAPH_STATUSES)[number];

export type PolygraphOutcome = 'PASS' | 'FAIL';

export const OPEN_POLYGRAPH_STATUSES: readonly PolygraphStatus[] = [
  'UNASSIGNED',
  'ASSIGNED',
  'SCHEDULED',
  'NO_SHOW',
  'PENDING_REVIEW',
  'RESULT_RETURNED',
];

export const isOpenAttempt = (status: PolygraphStatus) =>
  OPEN_POLYGRAPH_STATUSES.includes(status);

export interface PolygraphPlace {
  readonly locationId: string | null;
  readonly city: string;
  readonly address: string;
  readonly directions: string | null;
}

export interface PolygraphSession extends PolygraphPlace {
  readonly scheduledAt: Date;
}

export interface PolygraphAttemptFacts {
  readonly status: PolygraphStatus;
  readonly attemptNo: number;
  readonly hrUserId: string | null;
  readonly session: PolygraphSession | null;
  readonly cancelledAt: Date | null;
  readonly outcome: PolygraphOutcome | null;
}

export const hasStarted = (session: PolygraphSession, now: Date) =>
  now.getTime() >= session.scheduledAt.getTime();

export function copiedDirections(
  place: Pick<PolygraphPlace, 'city' | 'address' | 'directions'> | null,
  saved: Pick<PolygraphPlace, 'city' | 'address'>,
): string | null {
  return place && place.city === saved.city && place.address === saved.address
    ? place.directions
    : null;
}
