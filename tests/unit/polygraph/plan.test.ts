import { describe, expect, it } from 'vitest';
import type { VacancyStatus } from '../../../server/authz/types';
import { fixedClock } from '../../../server/domain/clock';
import {
  POLYGRAPH_STATUSES,
  type PolygraphAttemptFacts,
  type PolygraphStatus,
} from '../../../server/domain/polygraph/attempt';
import {
  polygraphPlan,
  type PolygraphCommand,
  type PolygraphFacts,
} from '../../../server/domain/polygraph/plan';
import { STAGES } from '../../../server/authz/types';

const NOW = new Date('2027-01-14T09:00:00Z');
const clock = fixedClock(NOW);
const FUTURE = new Date('2027-01-15T12:00:00Z');
const PAST = new Date('2027-01-13T09:00:00Z');
const place = {
  locationId: null,
  city: 'Демо-місто',
  address: 'вул. Демонстраційна, 1',
  directions: null,
};
const VACANCIES = [
  'OPEN',
  'ON_HOLD',
  'FILLED',
  'CANCELLED',
  'DRAFT',
] as const satisfies readonly VacancyStatus[];

const attempt = (
  status: PolygraphStatus,
  extra: Partial<PolygraphAttemptFacts> = {},
): PolygraphAttemptFacts => ({
  status,
  attemptNo: 1,
  hrUserId: status === 'UNASSIGNED' ? null : 'hr-1',
  session:
    status === 'UNASSIGNED' || status === 'ASSIGNED'
      ? null
      : { ...place, scheduledAt: PAST },
  cancelledAt: null,
  outcome:
    status === 'PENDING_REVIEW' || status === 'RESULT_RETURNED' ? 'PASS' : null,
  ...extra,
});

const facts = (
  vacancyStatus: VacancyStatus = 'OPEN',
  extra: Partial<PolygraphFacts> = {},
): PolygraphFacts => ({
  stage: 'POLYGRAPH',
  vacancyStatus,
  vacancyDeleted: false,
  ...extra,
});

const outcomeOf = (
  state: PolygraphAttemptFacts | null,
  command: PolygraphCommand,
  given: PolygraphFacts = facts(),
) => {
  const plan = polygraphPlan(state, command, given, clock);
  if (!plan.ok) return plan.code;
  return plan.stage ? `${plan.to}+${plan.stage}` : String(plan.to);
};

type Row = readonly [open: string, hold: string, filled: string, gone: string];
const every = (value: string): Row => [value, value, value, value];
const HOLD = 'VACANCY_ON_HOLD';
const CLOSED = 'VACANCY_NOT_OPEN';
const NO = 'INVALID_TRANSITION';
const start: Row = ['ASSIGNED', HOLD, 'ASSIGNED', CLOSED];
const firstDate: Row = ['SCHEDULED', HOLD, CLOSED, CLOSED];
const newDate: Row = ['SCHEDULED', 'SCHEDULED', 'SCHEDULED', CLOSED];
const passed: Row = ['PASSED+OFFER', HOLD, CLOSED, CLOSED];

interface Case {
  readonly title: string;
  readonly command: PolygraphCommand;
  readonly state?: (status: PolygraphStatus) => PolygraphAttemptFacts;
  readonly rows: Partial<Record<PolygraphStatus, Row>>;
  readonly otherwise?: Row;
}

const schedule = {
  action: 'schedule',
  scheduledAt: FUTURE,
  city: place.city,
  address: place.address,
} as const;

const upcoming = (status: PolygraphStatus) =>
  attempt(status, {
    session:
      status === 'SCHEDULED'
        ? { ...place, scheduledAt: new Date('2027-01-14T10:00:00Z') }
        : attempt(status).session,
  });

const CASES: readonly Case[] = [
  {
    title: 'assign',
    command: { action: 'assign', hrUserId: 'hr-2' },
    rows: {
      UNASSIGNED: start,
      ASSIGNED: every('ASSIGNED'),
      SCHEDULED: every('SCHEDULED'),
      NO_SHOW: every('NO_SHOW'),
      RESULT_RETURNED: every('RESULT_RETURNED'),
    },
  },
  {
    title: 'assign in the deactivation handover',
    command: { action: 'assign', hrUserId: 'hr-2', handover: true },
    rows: {
      UNASSIGNED: start,
      ASSIGNED: every('ASSIGNED'),
      SCHEDULED: every('SCHEDULED'),
      NO_SHOW: every('NO_SHOW'),
      RESULT_RETURNED: every('RESULT_RETURNED'),
      PENDING_REVIEW: every('PENDING_REVIEW'),
    },
  },
  {
    title: 'take',
    command: { action: 'assign', hrUserId: 'hr-2', take: true },
    rows: {
      UNASSIGNED: start,
      ASSIGNED: every('STALE_STATE'),
      SCHEDULED: every('STALE_STATE'),
      NO_SHOW: every('STALE_STATE'),
      PENDING_REVIEW: every('STALE_STATE'),
      RESULT_RETURNED: every('STALE_STATE'),
    },
  },
  {
    title: 'first date and new date before the start',
    command: schedule,
    state: upcoming,
    rows: {
      UNASSIGNED: every('POLYGRAPH_NOT_ASSIGNED'),
      ASSIGNED: firstDate,
      SCHEDULED: newDate,
      NO_SHOW: newDate,
    },
  },
  {
    title: 'new date after the start',
    command: schedule,
    rows: {
      UNASSIGNED: every('POLYGRAPH_NOT_ASSIGNED'),
      ASSIGNED: firstDate,
      SCHEDULED: [
        'POLYGRAPH_STARTED',
        'POLYGRAPH_STARTED',
        'POLYGRAPH_STARTED',
        CLOSED,
      ],
      NO_SHOW: newDate,
    },
  },
  {
    title: 'no-show before the start',
    command: { action: 'no-show' },
    state: upcoming,
    rows: { SCHEDULED: every('POLYGRAPH_NOT_STARTED') },
  },
  {
    title: 'no-show after the start',
    command: { action: 'no-show' },
    rows: { SCHEDULED: every('NO_SHOW') },
  },
  {
    title: 'result before the start',
    command: { action: 'result' },
    state: upcoming,
    rows: {
      SCHEDULED: every('POLYGRAPH_NOT_STARTED'),
      RESULT_RETURNED: every('PENDING_REVIEW'),
    },
  },
  {
    title: 'result after the start',
    command: { action: 'result' },
    rows: {
      SCHEDULED: every('PENDING_REVIEW'),
      RESULT_RETURNED: every('PENDING_REVIEW'),
    },
  },
  {
    title: 'return for correction',
    command: { action: 'return' },
    rows: { PENDING_REVIEW: every('RESULT_RETURNED') },
  },
  {
    title: 'confirm a pass',
    command: { action: 'review', decision: 'CONFIRM' },
    rows: { PENDING_REVIEW: passed },
  },
  {
    title: 'confirm a fail',
    command: { action: 'review', decision: 'CONFIRM' },
    state: (status) =>
      attempt(status, {
        outcome: status === 'PENDING_REVIEW' ? 'FAIL' : null,
      }),
    rows: { PENDING_REVIEW: every('FAILED') },
  },
  {
    title: 'not confirmed',
    command: { action: 'review', decision: 'NOT_CONFIRM' },
    rows: { PENDING_REVIEW: every('NOT_CONFIRMED') },
  },
  {
    title: 'retake',
    command: { action: 'retake' },
    rows: { FAILED: start, NOT_CONFIRMED: start },
  },
  {
    title: 'reject after review',
    command: { action: 'reject' },
    rows: {
      FAILED: every('null+REJECTED'),
      NOT_CONFIRMED: every('null+REJECTED'),
    },
  },
  ...(['REJECT', 'WITHDRAW', 'MOVE_BACK'] as const).map((by): Case => {
    const exit = (to: string): Row =>
      by === 'MOVE_BACK' ? [to, to, to, CLOSED] : every(to);
    return {
      title: `cancel on ${by}`,
      command: { action: 'cancel', by },
      rows: {
        UNASSIGNED: exit('CANCELLED'),
        ASSIGNED: exit('CANCELLED'),
        SCHEDULED: exit('CANCELLED'),
        NO_SHOW: exit('CANCELLED'),
        PENDING_REVIEW: exit('CANCELLED'),
        RESULT_RETURNED: exit('CANCELLED'),
      },
      otherwise: exit('null'),
    };
  }),
];

const column = { OPEN: 0, ON_HOLD: 1, FILLED: 2, CANCELLED: 3, DRAFT: 3 };

describe('polygraph plan [POLY-01..05, ADR-028 §4, D240]', () => {
  describe.each(CASES)('$title', (given) => {
    it.each(POLYGRAPH_STATUSES)('from %s', (status) => {
      const row = given.rows[status] ?? given.otherwise ?? every(NO);
      const state = (given.state ?? attempt)(status);
      for (const vacancy of VACANCIES) {
        expect(outcomeOf(state, given.command, facts(vacancy)), vacancy).toBe(
          row[column[vacancy]],
        );
        expect(
          outcomeOf(
            state,
            given.command,
            facts(vacancy, { vacancyDeleted: true }),
          ),
          `deleted ${vacancy}`,
        ).toBe(row[3]);
      }
    });

    it('without an attempt', () => {
      expect(outcomeOf(null, given.command)).toBe(
        given.command.action === 'cancel' ? 'null' : NO,
      );
    });

    it('outside «Поліграф» only an exit is planned', () => {
      for (const stage of STAGES.filter((value) => value !== 'POLYGRAPH'))
        for (const status of POLYGRAPH_STATUSES) {
          const state = (given.state ?? attempt)(status);
          expect(
            outcomeOf(state, given.command, facts('OPEN', { stage })),
          ).toBe(
            given.command.action === 'cancel'
              ? outcomeOf(state, given.command)
              : NO,
          );
        }
    });
  });

  it.each([
    ['2027-01-14T08:59:59Z', 'POLYGRAPH_STARTED', 'NO_SHOW'],
    ['2027-01-14T09:00:00Z', 'POLYGRAPH_STARTED', 'NO_SHOW'],
    ['2027-01-14T09:00:01Z', 'SCHEDULED', 'POLYGRAPH_NOT_STARTED'],
  ])(
    'treats a session at %s as started from that instant',
    (at, moved, noShow) => {
      const state = attempt('SCHEDULED', {
        session: { ...place, scheduledAt: new Date(at) },
      });
      expect(outcomeOf(state, schedule)).toBe(moved);
      expect(outcomeOf(state, { action: 'no-show' })).toBe(noShow);
    },
  );

  it('refuses a time that is not in the future', () => {
    for (const scheduledAt of [NOW, PAST])
      expect(outcomeOf(attempt('ASSIGNED'), { ...schedule, scheduledAt })).toBe(
        'TIME_IN_PAST',
      );
  });

  it('refuses a new date that changes nothing and accepts any one change', () => {
    const state = attempt('SCHEDULED', {
      session: { ...place, scheduledAt: FUTURE },
    });
    expect(outcomeOf(state, schedule)).toBe('NOTHING_CHANGED');
    for (const change of [
      { city: 'Інше місто' },
      { address: 'вул. Інша, 2' },
      { scheduledAt: new Date('2027-01-16T12:00:00Z') },
    ])
      expect(outcomeOf(state, { ...schedule, ...change })).toBe('SCHEDULED');
  });

  it('refuses a reassignment to the same HR', () => {
    expect(
      outcomeOf(attempt('ASSIGNED'), { action: 'assign', hrUserId: 'hr-1' }),
    ).toBe('NOTHING_CHANGED');
  });

  it('does not ask who recorded the result, so a reviewer may decide on his own [D247]', () => {
    expect(
      outcomeOf(attempt('PENDING_REVIEW', { hrUserId: 'head-hr' }), {
        action: 'review',
        decision: 'CONFIRM',
      }),
    ).toBe('PASSED+OFFER');
  });
});
