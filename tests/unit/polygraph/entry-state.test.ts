import { describe, expect, it } from 'vitest';
import {
  OPEN_POLYGRAPH_STATUSES,
  POLYGRAPH_STATUSES,
} from '@/lib/polygraph-options';
import { kyivInputToIso } from '@/lib/kyiv-datetime';
import { fixedClock } from '@/server/domain/clock';
import {
  attemptAfterEntry,
  attemptAfterExit,
  type StageEntry,
} from '@/server/domain/polygraph/entry';
import { polygraphPlan } from '@/server/domain/polygraph/plan';
import { polygraphState } from '@/server/domain/polygraph/state';
import { attempt, clock, FUTURE, NOW, PAST } from './fixtures';

const CLOSED = new Date('2027-01-13T10:00:00Z');
const interviewPass: StageEntry = { type: 'interviewPass' };
const moveBack = (hrEligible: boolean): StageEntry => ({
  type: 'offerMoveBack',
  hrEligible,
});
const undo = (hrEligible: boolean): StageEntry => ({
  type: 'undoReject',
  closedAt: CLOSED,
  hrEligible,
});
const cancelled = (overrides = {}) =>
  attempt({
    status: 'CANCELLED',
    cancelledAt: CLOSED,
    scheduledAt: FUTURE,
    ...overrides,
  });
const unassigned = { status: 'UNASSIGNED' };
const assigned = { status: 'ASSIGNED', hrUserId: 'hr-1' };

describe('attemptAfterEntry [POLY-01, D241, D251]', () => {
  const entries = [interviewPass, moveBack(true), undo(true)];

  it.each(OPEN_POLYGRAPH_STATUSES)('keeps an open %s attempt', (status) => {
    for (const entry of entries)
      expect(attemptAfterEntry(attempt({ status }), entry, clock)).toBeNull();
  });

  it.each([
    ['pass, no attempt', null, interviewPass, unassigned],
    ['pass after a cancel', cancelled(), interviewPass, unassigned],
    ['offer back', attempt({ status: 'PASSED' }), moveBack(true), assigned],
    [
      'offer back, HR gone',
      attempt({ status: 'PASSED' }),
      moveBack(false),
      unassigned,
    ],
    ['offer back, no attempt', null, moveBack(true), unassigned],
    ['undo, no attempt', null, undo(true), unassigned],
    [
      'undo, future time',
      cancelled(),
      undo(true),
      {
        status: 'SCHEDULED',
        hrUserId: 'hr-1',
        locationId: 'place-1',
        city: 'Київ',
        address: 'вул. Тестова, 1',
        directions: 'Другий поверх',
        scheduledAt: FUTURE,
      },
    ],
    ['undo, past time', cancelled({ scheduledAt: PAST }), undo(true), assigned],
    [
      'undo, time is now',
      cancelled({ scheduledAt: NOW }),
      undo(true),
      assigned,
    ],
    ['undo, no time', cancelled({ scheduledAt: null }), undo(true), assigned],
    ['undo, purged place', cancelled({ city: null }), undo(true), assigned],
    ['undo, HR gone', cancelled(), undo(false), unassigned],
    [
      'undo, never had HR',
      cancelled({ hrUserId: null }),
      undo(true),
      unassigned,
    ],
    [
      'undo, cancelled by an earlier close',
      cancelled({ cancelledAt: PAST }),
      undo(true),
      unassigned,
    ],
    ['undo keeps passed', attempt({ status: 'PASSED' }), undo(true), null],
    ['undo keeps failed', attempt({ status: 'FAILED' }), undo(true), null],
    [
      'undo keeps not confirmed',
      attempt({ status: 'NOT_CONFIRMED' }),
      undo(true),
      null,
    ],
  ] as const)('%s', (_name, latest, entry, expected) => {
    expect(attemptAfterEntry(latest, entry, clock)).toEqual(expected);
  });
});

describe('attemptAfterExit: reject, withdraw, move back [PIPE-06]', () => {
  it.each(POLYGRAPH_STATUSES)('%s', (status) => {
    const open = (OPEN_POLYGRAPH_STATUSES as readonly string[]).includes(
      status,
    );
    expect(attemptAfterExit(attempt({ status }), CLOSED, clock)).toEqual(
      open ? { status: 'CANCELLED', cancelledAt: CLOSED } : null,
    );
  });

  it('uses the clock without a close time and skips a missing attempt', () => {
    expect(attemptAfterExit(attempt(), null, clock)?.cancelledAt).toEqual(NOW);
    expect(attemptAfterExit(null, null, clock)).toBeNull();
  });
});

describe('polygraphState [ADR-028 §9.1]', () => {
  it.each([
    ['UNASSIGNED', null, 'UNASSIGNED'],
    ['ASSIGNED', null, 'ASSIGNED'],
    ['SCHEDULED', FUTURE, 'SCHEDULED'],
    ['SCHEDULED', NOW, 'AWAITING_RESULT'],
    ['SCHEDULED', PAST, 'AWAITING_RESULT'],
    ['NO_SHOW', PAST, 'NEEDS_NEW_TIME'],
    ['PENDING_REVIEW', PAST, 'AWAITING_REVIEW'],
    ['RESULT_RETURNED', PAST, 'RETURNED'],
    ['PASSED', PAST, 'DECIDED'],
    ['FAILED', PAST, 'DECIDED'],
    ['NOT_CONFIRMED', PAST, 'DECIDED'],
    ['CANCELLED', null, 'CANCELLED'],
  ] as const)('%s', (status, scheduledAt, state) => {
    expect(polygraphState({ status, scheduledAt }, clock, true)).toBe(state);
    expect(polygraphState({ status, scheduledAt }, clock, false)).toBe(
      state === 'RETURNED' ? 'AWAITING_RESULT' : state,
    );
  });
});

describe('Kyiv wall time over clock changes [POLY-02]', () => {
  const kyiv = (value: string) => new Date(kyivInputToIso(value)!);

  it.each([
    ['2027-03-29T10:00', '2027-03-29T07:00:00.000Z'],
    ['2027-01-14T11:00', '2027-01-14T09:00:00.000Z'],
  ])('%s is stored as %s', (wall, utc) => {
    expect(kyivInputToIso(wall)).toBe(utc);
  });

  it('has no 03:30 on the spring change day', () => {
    expect(kyivInputToIso('2027-03-28T03:30')).toBeNull();
  });

  it.each([
    ['2027-03-28T02:59', '2027-03-28T04:00'],
    ['2026-10-25T02:59', '2026-10-25T04:00'],
  ])('starts by instant between %s and %s', (before, start) => {
    const facts = attempt({ status: 'SCHEDULED', scheduledAt: kyiv(start) });
    const record = (now: Date) =>
      polygraphPlan(
        facts,
        { type: 'noShow', comment: 'Не прийшов' },
        { stage: 'POLYGRAPH', vacancyStatus: 'OPEN', vacancyDeleted: false },
        fixedClock(now),
      ).ok;
    expect(record(kyiv(before))).toBe(false);
    expect(record(new Date(kyiv(start).getTime() - 1))).toBe(false);
    expect(record(kyiv(start))).toBe(true);
  });
});
