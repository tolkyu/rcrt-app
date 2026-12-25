import type { Clock } from '../clock';
import {
  isOpenAttempt,
  type PolygraphAttemptFacts,
  type PolygraphSession,
  type PolygraphStatus,
} from './attempt';

export type StageEntry =
  | { readonly kind: 'INTERVIEW_PASS' }
  | { readonly kind: 'RETAKE'; readonly hrUserId: string }
  | {
      readonly kind: 'MOVE_BACK_FROM_OFFER';
      readonly previousHrEligible: boolean;
    }
  | {
      readonly kind: 'UNDO_REJECT';
      readonly closedAt: Date;
      readonly previousHrEligible: boolean;
    };

export interface NewAttempt {
  readonly attemptNo: number;
  readonly status: Extract<
    PolygraphStatus,
    'UNASSIGNED' | 'ASSIGNED' | 'SCHEDULED'
  >;
  readonly hrUserId: string | null;
  readonly session: PolygraphSession | null;
}

export function attemptAfterEntry(
  latest: PolygraphAttemptFacts | null,
  entry: StageEntry,
  clock: Clock,
): NewAttempt | null {
  if (latest && isOpenAttempt(latest.status)) return null;
  const attemptNo = (latest?.attemptNo ?? 0) + 1;
  const unassigned: NewAttempt = {
    attemptNo,
    status: 'UNASSIGNED',
    hrUserId: null,
    session: null,
  };
  const assigned = (hrUserId: string | null): NewAttempt =>
    hrUserId
      ? { attemptNo, status: 'ASSIGNED', hrUserId, session: null }
      : unassigned;
  switch (entry.kind) {
    case 'INTERVIEW_PASS':
      return unassigned;
    case 'RETAKE':
      return assigned(entry.hrUserId);
    case 'MOVE_BACK_FROM_OFFER':
      return assigned(
        entry.previousHrEligible ? (latest?.hrUserId ?? null) : null,
      );
    case 'UNDO_REJECT': {
      if (!latest) return unassigned;
      if (latest.status !== 'CANCELLED') return null;
      if (
        latest.cancelledAt?.getTime() !== entry.closedAt.getTime() ||
        !entry.previousHrEligible
      )
        return unassigned;
      const next = assigned(latest.hrUserId);
      return next.hrUserId &&
        latest.session &&
        latest.session.scheduledAt.getTime() > clock.now().getTime()
        ? { ...next, status: 'SCHEDULED', session: latest.session }
        : next;
    }
  }
}
