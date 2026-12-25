import type { Clock } from '../clock';
import { isOpenAttempt, type PolygraphAttemptFacts } from './attempt';

export type StageEntry =
  | { readonly type: 'interviewPass' }
  | { readonly type: 'offerMoveBack'; readonly hrEligible: boolean }
  | {
      readonly type: 'undoReject';
      readonly closedAt: Date;
      readonly hrEligible: boolean;
    };

export type NewAttempt =
  | { readonly status: 'UNASSIGNED' }
  | { readonly status: 'ASSIGNED'; readonly hrUserId: string }
  | {
      readonly status: 'SCHEDULED';
      readonly hrUserId: string;
      readonly locationId: string | null;
      readonly city: string;
      readonly address: string;
      readonly directions: string | null;
      readonly scheduledAt: Date;
    };

const UNASSIGNED: NewAttempt = { status: 'UNASSIGNED' };

const forHr = (hrUserId: string | null, eligible: boolean): NewAttempt =>
  hrUserId && eligible ? { status: 'ASSIGNED', hrUserId } : UNASSIGNED;

/** `null` keeps the latest attempt: one open attempt at most, and undo never replaces a decided one (D251). */
export function attemptAfterEntry(
  latest: PolygraphAttemptFacts | null,
  entry: StageEntry,
  clock: Clock,
): NewAttempt | null {
  if (latest && isOpenAttempt(latest.status)) return null;
  switch (entry.type) {
    case 'interviewPass':
      return UNASSIGNED;
    case 'offerMoveBack':
      return forHr(latest?.hrUserId ?? null, entry.hrEligible);
    case 'undoReject': {
      if (!latest) return UNASSIGNED;
      if (latest.status !== 'CANCELLED') return null;
      if (latest.cancelledAt?.getTime() !== entry.closedAt.getTime())
        return UNASSIGNED;
      const { hrUserId, scheduledAt, city, address } = latest;
      return hrUserId &&
        entry.hrEligible &&
        city &&
        address &&
        scheduledAt &&
        scheduledAt.getTime() > clock.now().getTime()
        ? {
            status: 'SCHEDULED',
            hrUserId,
            locationId: latest.locationId,
            city,
            address,
            directions: latest.directions,
            scheduledAt,
          }
        : forHr(hrUserId, entry.hrEligible);
    }
    default: {
      const unreachable: never = entry;
      throw new Error(`Unhandled entry ${JSON.stringify(unreachable)}`);
    }
  }
}

export function attemptAfterExit(
  latest: PolygraphAttemptFacts | null,
  closedAt: Date | null,
  clock: Clock,
): { readonly status: 'CANCELLED'; readonly cancelledAt: Date } | null {
  return latest && isOpenAttempt(latest.status)
    ? { status: 'CANCELLED', cancelledAt: closedAt ?? clock.now() }
    : null;
}
