import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../server/domain/clock';
import {
  copiedDirections,
  OPEN_POLYGRAPH_STATUSES,
  POLYGRAPH_STATUSES,
  type PolygraphAttemptFacts,
  type PolygraphStatus,
} from '../../../server/domain/polygraph/attempt';
import {
  attemptAfterEntry,
  type StageEntry,
} from '../../../server/domain/polygraph/entry';
import { polygraphState } from '../../../server/domain/polygraph/state';

const NOW = new Date('2027-01-14T09:00:00Z');
const clock = fixedClock(NOW);
const CLOSED_AT = new Date('2027-01-13T10:00:00Z');
const session = {
  locationId: 'place-1',
  city: 'Демо-місто',
  address: 'вул. Демонстраційна, 1',
  directions: 'Другий поверх',
  scheduledAt: new Date('2027-01-15T12:00:00Z'),
};

const record = (
  status: PolygraphStatus,
  extra: Partial<PolygraphAttemptFacts> = {},
): PolygraphAttemptFacts => ({
  status,
  attemptNo: 2,
  hrUserId: 'hr-1',
  session,
  cancelledAt: status === 'CANCELLED' ? CLOSED_AT : null,
  outcome: 'FAIL',
  ...extra,
});

const unassigned = { status: 'UNASSIGNED', hrUserId: null, session: null };
const assigned = { status: 'ASSIGNED', hrUserId: 'hr-1', session: null };
const scheduled = { status: 'SCHEDULED', hrUserId: 'hr-1', session };
const entries: readonly StageEntry[] = [
  { kind: 'INTERVIEW_PASS' },
  { kind: 'RETAKE', hrUserId: 'hr-2' },
  { kind: 'MOVE_BACK_FROM_OFFER', previousHrEligible: true },
  { kind: 'UNDO_REJECT', closedAt: CLOSED_AT, previousHrEligible: true },
];

describe('attempt on entry to «Поліграф» [ADR-028 §4, D241, D251]', () => {
  it.each(entries)('adds nothing beside an open attempt: $kind', (entry) => {
    for (const status of OPEN_POLYGRAPH_STATUSES)
      expect(attemptAfterEntry(record(status), entry, clock)).toBeNull();
  });

  it.each(entries)('starts at attempt 1 without history: $kind', (entry) => {
    expect(attemptAfterEntry(null, entry, clock)).toEqual(
      entry.kind === 'RETAKE'
        ? {
            attemptNo: 1,
            status: 'ASSIGNED',
            hrUserId: 'hr-2',
            session: null,
          }
        : { attemptNo: 1, ...unassigned },
    );
  });

  it.each(['PASSED', 'FAILED', 'NOT_CONFIRMED', 'CANCELLED'] as const)(
    'numbers the next attempt after %s',
    (status) => {
      const latest = record(status);
      const next = (entry: StageEntry) =>
        attemptAfterEntry(latest, entry, clock);
      expect(next({ kind: 'INTERVIEW_PASS' })).toEqual({
        attemptNo: 3,
        ...unassigned,
      });
      expect(next({ kind: 'RETAKE', hrUserId: 'hr-2' })).toMatchObject({
        attemptNo: 3,
        status: 'ASSIGNED',
        hrUserId: 'hr-2',
      });
      expect(
        next({ kind: 'MOVE_BACK_FROM_OFFER', previousHrEligible: true }),
      ).toEqual({ attemptNo: 3, ...assigned });
      expect(
        next({ kind: 'MOVE_BACK_FROM_OFFER', previousHrEligible: false }),
      ).toEqual({ attemptNo: 3, ...unassigned });
    },
  );

  const undo = (
    latest: PolygraphAttemptFacts,
    previousHrEligible = true,
    closedAt = CLOSED_AT,
  ) =>
    attemptAfterEntry(
      latest,
      { kind: 'UNDO_REJECT', closedAt, previousHrEligible },
      clock,
    );

  it('keeps a future session and the HR when undo reverses the close that cancelled', () => {
    expect(undo(record('CANCELLED'))).toEqual({ attemptNo: 3, ...scheduled });
  });

  it('drops a time that is not in the future and keeps the HR', () => {
    for (const scheduledAt of [NOW, CLOSED_AT])
      expect(
        undo(record('CANCELLED', { session: { ...session, scheduledAt } })),
      ).toEqual({ attemptNo: 3, ...assigned });
    expect(undo(record('CANCELLED', { session: null }))).toEqual({
      attemptNo: 3,
      ...assigned,
    });
  });

  it('gives an unassigned attempt for an ineligible or missing HR and for another cancellation', () => {
    for (const next of [
      undo(record('CANCELLED'), false),
      undo(record('CANCELLED', { hrUserId: null })),
      undo(record('CANCELLED'), true, NOW),
    ])
      expect(next).toEqual({ attemptNo: 3, ...unassigned });
  });

  it('leaves a final attempt as it is after undo', () => {
    for (const status of ['PASSED', 'FAILED', 'NOT_CONFIRMED'] as const)
      expect(undo(record(status))).toBeNull();
  });
});

const BEFORE = {
  UNASSIGNED: 'UNASSIGNED',
  ASSIGNED: 'ASSIGNED',
  SCHEDULED: 'SCHEDULED',
  NO_SHOW: 'NEEDS_NEW_TIME',
  PENDING_REVIEW: 'AWAITING_REVIEW',
  RESULT_RETURNED: 'RETURNED',
  PASSED: 'DECIDED',
  FAILED: 'DECIDED',
  NOT_CONFIRMED: 'DECIDED',
  CANCELLED: 'CANCELLED',
} as const;

describe('neutral state codes [ADR-028 §9.1, D258]', () => {
  it.each(POLYGRAPH_STATUSES)('maps %s for both reader classes', (status) => {
    const started = record(status, {
      session: { ...session, scheduledAt: NOW },
    });
    const after = status === 'SCHEDULED' ? 'AWAITING_RESULT' : BEFORE[status];
    expect(polygraphState(record(status), true, clock)).toBe(BEFORE[status]);
    expect(polygraphState(started, true, clock)).toBe(after);
    const other = status === 'RESULT_RETURNED' ? 'AWAITING_RESULT' : null;
    expect(polygraphState(record(status), false, clock)).toBe(
      other ?? BEFORE[status],
    );
    expect(polygraphState(started, false, clock)).toBe(other ?? after);
  });
});

describe('«Як знайти» [ADR-028 §3, D258]', () => {
  it('is copied only while city and address equal those of the chosen place', () => {
    expect(copiedDirections(session, session)).toBe('Другий поверх');
    expect(copiedDirections(session, { ...session, city: 'Інше' })).toBeNull();
    expect(
      copiedDirections(session, { ...session, address: 'Інша' }),
    ).toBeNull();
    expect(copiedDirections(null, session)).toBeNull();
  });
});
