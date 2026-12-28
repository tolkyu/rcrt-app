import { describe, expect, it } from 'vitest';
import {
  STAGES,
  type Stage,
  type VacancyStatus,
} from '../../../server/authz/types';
import { fixedClock } from '../../../server/domain/clock';
import {
  plannedEndDate,
  type ProbationFacts,
} from '../../../server/domain/probation/period';
import {
  probationActions,
  probationPlan,
  type ProbationCase,
  type ProbationCommand,
} from '../../../server/domain/probation/plan';

type Grants = Parameters<typeof probationPlan>[3];

const ROLES = {
  ADMIN: [
    'application.move.probation',
    'application.reject.hr',
    'probation.pass',
    'probation.pass.override',
    'probation.fail',
    'probation.fail.after_end',
    'probation.correct',
    'probation.undo',
  ],
  HEAD_HR: [
    'application.move.probation',
    'application.reject.hr',
    'probation.pass',
    'probation.pass.override',
    'probation.fail',
  ],
  HR: ['application.move.probation', 'application.reject.hr'],
  TEAM_LEAD: ['probation.pass', 'probation.fail'],
  HEAD_RECRUITER: ['application.reject.hr'],
  RECRUITER: [],
  FINANCE: [],
} as const satisfies Record<string, readonly string[]>;
type Role = keyof typeof ROLES;
const grants = (role: Role): Grants => new Set(ROLES[role]);
const admin = grants('ADMIN');

const noon = (date: string) => fixedClock(new Date(`${date}T09:00:00Z`));

const offer = {
  id: 'offer-1',
  versionNo: 2,
  days: 90,
  answeredOn: '2027-02-20',
  confirmedStartDate: '2027-03-01',
};

const facts = (patch: Partial<ProbationCase> = {}): ProbationCase => ({
  stage: 'PROBATION',
  vacancyStatus: 'OPEN',
  vacancyDeleted: false,
  acceptedOffer: offer,
  activeInGroup: false,
  vacancyTeamLeadId: 'lead-1',
  applicationCreatedAt: new Date('2026-12-01T09:00:00Z'),
  ...patch,
});

const active = (startDate = '2027-03-01', days = 90): ProbationFacts => ({
  startDate,
  days,
  plannedEndDate: plannedEndDate(startDate, days),
  status: 'ACTIVE',
  actualEndDate: null,
  closedAt: null,
});

const closedAt = new Date('2027-05-10T09:00:00Z');
const closed = (status: 'PASSED' | 'FAILED'): ProbationFacts => ({
  ...active(),
  status,
  actualEndDate: '2027-05-10',
  closedAt,
});

const commands: Record<ProbationCommand['type'], ProbationCommand> = {
  confirmFirstDay: { type: 'confirmFirstDay', startDate: '2027-03-01' },
  noShow: { type: 'noShow', comment: null },
  pass: { type: 'pass', comment: 'ok' },
  fail: { type: 'fail', reasonCode: 'OTHER', comment: 'why' },
  correct: { type: 'correct', startDate: '2027-02-25', comment: 'typo' },
  undo: { type: 'undo', comment: 'mistake' },
};

const shown = (
  role: Role,
  current: ProbationFacts | null,
  input: ProbationCase,
  today: string,
) =>
  probationActions(current, input, grants(role), noon(today)).map(
    ({ action, commentRequired, disabledFrom }) =>
      `${action}${commentRequired ? '!' : ''}${disabledFrom ? `@${disabledFrom}` : ''}`,
  );

const roles = Object.keys(ROLES) as Role[];
const byRole = (
  current: ProbationFacts | null,
  input: ProbationCase,
  today: string,
) =>
  Object.fromEntries(
    roles.map((role) => [role, shown(role, current, input, today)]),
  );

const none = {
  HR: [],
  HEAD_RECRUITER: [],
  RECRUITER: [],
  FINANCE: [],
};

describe('actions per role and day [PROB-01, PROB-03, PROB-04, ADR-030 §3.1]', () => {
  const early = (from: string) => ({
    ...none,
    ADMIN: ['pass!', 'fail', 'correct!'],
    HEAD_HR: ['pass!', 'fail'],
    TEAM_LEAD: [`pass@${from}`, 'fail'],
  });
  const own = {
    ...none,
    ADMIN: ['pass', 'fail', 'correct!'],
    HEAD_HR: ['pass', 'fail'],
    TEAM_LEAD: ['pass', 'fail'],
  };
  const overdue = {
    ...none,
    ADMIN: ['pass', 'fail!', 'correct!'],
    HEAD_HR: ['pass'],
    TEAM_LEAD: ['pass'],
  };

  it.each([
    ['2027-03-01', '2027-03-01', 90, early('2027-03-31')],
    ['2027-03-01', '2027-03-30', 90, early('2027-03-31')],
    ['2027-03-01', '2027-03-31', 90, own],
    ['2027-03-01', '2027-05-29', 90, own],
    ['2027-03-01', '2027-05-30', 90, overdue],
    ['2027-10-01', '2027-10-01', 30, early('2027-10-31')],
    ['2027-10-01', '2027-10-30', 30, early('2027-10-31')],
    ['2027-10-01', '2027-10-31', 30, overdue],
  ] as const)('start %s, today %s, %i days', (start, today, days, expected) => {
    expect(byRole(active(start, days), facts(), today)).toEqual(expected);
  });

  const atOffer = facts({ stage: 'OFFER' });
  it.each([
    ['2027-02-28', ['confirmFirstDay'], ['confirmFirstDay'], []],
    [
      '2027-03-01',
      ['confirmFirstDay', 'noShow'],
      ['confirmFirstDay', 'noShow'],
      ['noShow'],
    ],
  ])('accepted offer on %s', (today, admins, hr, headRecruiter) => {
    expect(byRole(null, atOffer, today)).toEqual({
      ADMIN: admins,
      HEAD_HR: hr,
      HR: hr,
      TEAM_LEAD: [],
      HEAD_RECRUITER: headRecruiter,
      RECRUITER: [],
      FINANCE: [],
    });
  });

  it.each([
    ['PASSED', 'PROBATION_PASSED'],
    ['FAILED', 'PROBATION_FAILED'],
  ] as const)('only an Admin undoes a %s probation', (status, stage) => {
    expect(byRole(closed(status), facts({ stage }), '2027-05-17')).toEqual({
      ...none,
      ADMIN: ['undo!'],
      HEAD_HR: [],
      TEAM_LEAD: [],
    });
    expect(
      shown('ADMIN', closed(status), facts({ stage }), '2027-05-18'),
    ).toEqual([]);
    expect(
      shown(
        'ADMIN',
        closed(status),
        facts({ stage, activeInGroup: true }),
        '2027-05-11',
      ),
    ).toEqual([]);
  });

  it('offers an override holder without the plain pass only the override', () => {
    expect(
      probationActions(
        active(),
        facts(),
        new Set(['probation.pass.override'] as const),
        noon('2027-03-10'),
      ),
    ).toEqual([{ action: 'pass', disabledFrom: null, commentRequired: true }]);
  });
});

describe('vacancy status [D284]', () => {
  it.each([
    ['DRAFT', 'VACANCY_NOT_OPEN'],
    ['OPEN', null],
    ['ON_HOLD', 'VACANCY_ON_HOLD'],
    ['FILLED', null],
    ['CANCELLED', 'VACANCY_NOT_OPEN'],
  ] as const satisfies readonly (readonly [VacancyStatus, string | null])[])(
    '%s',
    (vacancyStatus, code) => {
      const clock = noon('2027-03-10');
      const confirm = probationPlan(
        null,
        commands.confirmFirstDay,
        facts({ stage: 'OFFER', vacancyStatus }),
        admin,
        clock,
      );
      expect(confirm.ok ? null : confirm.code).toBe(code);
      expect(
        probationPlan(
          null,
          commands.noShow,
          facts({ stage: 'OFFER', vacancyStatus }),
          admin,
          clock,
        ).ok,
      ).toBe(true);
      for (const type of ['pass', 'fail', 'correct'] as const)
        expect(
          probationPlan(
            active(),
            commands[type],
            facts({ vacancyStatus }),
            admin,
            clock,
          ).ok,
        ).toBe(true);
      expect(
        probationPlan(
          closed('PASSED'),
          commands.undo,
          facts({ vacancyStatus, stage: 'PROBATION_PASSED' }),
          admin,
          noon('2027-05-11'),
        ).ok,
      ).toBe(true);
    },
  );

  it('refuses a first day on a deleted vacancy', () => {
    expect(
      probationPlan(
        null,
        commands.confirmFirstDay,
        facts({ stage: 'OFFER', vacancyDeleted: true }),
        admin,
        noon('2027-03-10'),
      ),
    ).toEqual({ ok: false, code: 'VACANCY_NOT_OPEN' });
  });
});

describe('wrong stage or probation state [PIPE-06, PROB-05]', () => {
  const allowed: Record<ProbationCommand['type'], Stage> = {
    confirmFirstDay: 'OFFER',
    noShow: 'OFFER',
    pass: 'PROBATION',
    fail: 'PROBATION',
    correct: 'PROBATION',
    undo: 'PROBATION_PASSED',
  };
  const records = {
    confirmFirstDay: null,
    noShow: null,
    pass: active(),
    fail: active(),
    correct: active(),
    undo: closed('PASSED'),
  };

  it.each(Object.values(commands))('$type', (command) => {
    for (const stage of STAGES) {
      const result = probationPlan(
        records[command.type],
        command,
        facts({ stage }),
        admin,
        noon('2027-05-11'),
      );
      expect(result.ok).toBe(stage === allowed[command.type]);
      if (!result.ok) expect(result.code).toBe('INVALID_TRANSITION');
    }
  });

  it.each([
    ['second first day', active(), commands.confirmFirstDay, 'OFFER'],
    ['no-show with a record', active(), commands.noShow, 'OFFER'],
    ['pass without a record', null, commands.pass, 'PROBATION'],
    ['pass of a passed one', closed('PASSED'), commands.pass, 'PROBATION'],
    ['fail of a failed one', closed('FAILED'), commands.fail, 'PROBATION'],
    ['correction after close', closed('PASSED'), commands.correct, 'PROBATION'],
    ['undo of an active one', active(), commands.undo, 'PROBATION_PASSED'],
    [
      'undo with a mismatched stage',
      closed('FAILED'),
      commands.undo,
      'PROBATION_PASSED',
    ],
  ] as const)('%s', (_, current, command, stage) => {
    expect(
      probationPlan(
        current,
        command,
        facts({ stage }),
        admin,
        noon('2027-05-11'),
      ),
    ).toEqual({ ok: false, code: 'INVALID_TRANSITION' });
  });
});

describe('first day and no-show [PROB-01, D191]', () => {
  const atOffer = facts({ stage: 'OFFER' });

  it('takes the length from the accepted offer', () => {
    expect(
      probationPlan(
        null,
        commands.confirmFirstDay,
        atOffer,
        admin,
        noon('2027-03-01'),
      ),
    ).toEqual({
      ok: true,
      write: {
        type: 'confirmFirstDay',
        offerId: 'offer-1',
        offerVersionNo: 2,
        startDate: '2027-03-01',
        days: 90,
        plannedEndDate: '2027-05-29',
        status: 'ACTIVE',
      },
    });
  });

  it.each([
    ['2027-03-02', 'DATE_IN_FUTURE'],
    ['2027-02-19', 'DATE_BEFORE_ACCEPTANCE'],
    ['2027-02-20', null],
  ])('start date %s', (startDate, code) => {
    const result = probationPlan(
      null,
      { type: 'confirmFirstDay', startDate },
      atOffer,
      admin,
      noon('2027-03-01'),
    );
    expect(result.ok ? null : result.code).toBe(code);
  });

  it('judges «today» by Kyiv, not UTC', () => {
    const command = {
      type: 'confirmFirstDay',
      startDate: '2027-03-31',
    } as const;
    for (const [instant, ok] of [
      ['2027-03-30T20:59:59Z', false],
      ['2027-03-30T21:00:00Z', true],
    ] as const)
      expect(
        probationPlan(
          null,
          command,
          atOffer,
          admin,
          fixedClock(new Date(instant)),
        ).ok,
      ).toBe(ok);
  });

  it.each([commands.confirmFirstDay, commands.noShow])(
    'needs an accepted offer for $type',
    (command) => {
      expect(
        probationPlan(
          null,
          command,
          facts({ stage: 'OFFER', acceptedOffer: null }),
          admin,
          noon('2027-03-10'),
        ),
      ).toEqual({ ok: false, code: 'OFFER_NOT_ACCEPTED' });
    },
  );

  it('records a no-show only from the planned day', () => {
    expect(
      probationPlan(null, commands.noShow, atOffer, admin, noon('2027-02-28')),
    ).toEqual({ ok: false, code: 'FIRST_DAY_NOT_REACHED' });
    expect(
      probationPlan(null, commands.noShow, atOffer, admin, noon('2027-03-01')),
    ).toEqual({
      ok: true,
      write: {
        type: 'noShow',
        reasonCode: 'FIRST_DAY_NO_SHOW',
        comment: null,
      },
    });
  });
});

describe('pass and fail [PROB-03, PROB-04, PROB-09, D185, D191]', () => {
  const run = (role: Role, command: ProbationCommand, today: string) =>
    probationPlan(active(), command, facts(), grants(role), noon(today));

  it.each([
    ['TEAM_LEAD', '2027-03-30', 'ok', 'PROBATION_MIN_30_DAYS'],
    ['HEAD_HR', '2027-03-30', null, 'COMMENT_REQUIRED'],
    ['ADMIN', '2027-03-01', null, 'COMMENT_REQUIRED'],
  ] as const)('%s before day 31', (role, today, comment, code) => {
    expect(run(role, { type: 'pass', comment }, today)).toEqual({
      ok: false,
      code,
    });
  });

  it.each([
    ['HEAD_HR', '2027-03-30', '2027-03-30', true, true],
    ['TEAM_LEAD', '2027-03-31', '2027-03-31', true, false],
    ['TEAM_LEAD', '2027-05-29', '2027-05-29', false, false],
    ['TEAM_LEAD', '2027-06-02', '2027-05-29', false, false],
  ] as const)(
    '%s passes on %s',
    (role, today, actualEndDate, early, passedByOverride) => {
      expect(run(role, commands.pass, today)).toEqual({
        ok: true,
        write: {
          type: 'pass',
          status: 'PASSED',
          actualEndDate,
          early,
          passedByOverride,
          closedAt: new Date(`${today}T09:00:00Z`),
          comment: 'ok',
        },
      });
    },
  );

  it('lets a page opened on day 30 pass normally on day 31', () => {
    expect(
      run('TEAM_LEAD', { type: 'pass', comment: null }, '2027-03-31'),
    ).toMatchObject({ ok: true, write: { passedByOverride: false } });
  });

  it.each([
    ['TEAM_LEAD', '2027-05-30', 'why', 'PROBATION_ENDED'],
    ['HEAD_HR', '2027-05-30', 'why', 'PROBATION_ENDED'],
    ['ADMIN', '2027-05-30', '  ', 'COMMENT_REQUIRED'],
  ] as const)('%s fails on %s', (role, today, comment, code) => {
    expect(
      run(role, { type: 'fail', reasonCode: 'OTHER', comment }, today),
    ).toEqual({ ok: false, code });
  });

  it.each([
    ['TEAM_LEAD', '2027-03-01', '2027-03-01', 1],
    ['HEAD_HR', '2027-05-29', '2027-05-29', 90],
    ['ADMIN', '2027-06-15', '2027-05-29', 90],
  ] as const)(
    '%s closes as failed on %s',
    (role, today, actualEndDate, daysWorked) => {
      expect(run(role, commands.fail, today)).toEqual({
        ok: true,
        write: {
          type: 'fail',
          status: 'FAILED',
          actualEndDate,
          daysWorked,
          failReasonCode: 'OTHER',
          closedAt: new Date(`${today}T09:00:00Z`),
          comment: 'why',
        },
      });
    },
  );
});

describe('correction and undo [PROB-05, D282, D283]', () => {
  const correct = (startDate: string, comment = 'typo') =>
    probationPlan(
      active(),
      { type: 'correct', startDate, comment },
      facts(),
      admin,
      noon('2027-04-01'),
    );

  it.each([
    ['2027-03-02', 'typo', 'PROBATION_EXTENSION_FORBIDDEN'],
    ['2027-03-01', 'typo', 'NOTHING_CHANGED'],
    ['2027-02-19', 'typo', 'DATE_BEFORE_ACCEPTANCE'],
    ['2027-02-25', ' ', 'COMMENT_REQUIRED'],
  ])('refuses start %s with comment «%s»', (startDate, comment, code) => {
    expect(correct(startDate, comment)).toEqual({ ok: false, code });
  });

  it('moves the end earlier by the same days', () => {
    expect(correct('2027-02-25')).toEqual({
      ok: true,
      write: {
        type: 'correct',
        startDate: '2027-02-25',
        plannedEndDate: '2027-05-25',
        comment: 'typo',
      },
    });
  });

  it('has no acceptance bound for a backfilled record without an offer', () => {
    expect(
      probationPlan(
        active(),
        { type: 'correct', startDate: '2027-01-01', comment: 'typo' },
        facts({ acceptedOffer: null }),
        admin,
        noon('2027-04-01'),
      ).ok,
    ).toBe(true);
  });

  const shownWithoutLead = (
    current: ProbationFacts,
    stage: Stage,
    today: string,
  ) =>
    probationActions(
      current,
      facts({ stage, vacancyTeamLeadId: null }),
      admin,
      noon(today),
    );

  const undo = (instant: string, patch: Partial<ProbationCase> = {}) =>
    probationPlan(
      closed('FAILED'),
      commands.undo,
      facts({ stage: 'PROBATION_FAILED', ...patch }),
      admin,
      fixedClock(new Date(instant)),
    );

  it('reopens with the same dates until the end of the seventh Kyiv day', () => {
    expect(undo('2027-05-17T20:59:59Z')).toEqual({
      ok: true,
      write: {
        type: 'undo',
        status: 'ACTIVE',
        actualEndDate: null,
        passedByOverride: false,
        failReasonCode: null,
        closedAt: null,
        comment: 'mistake',
      },
    });
    expect(undo('2027-05-17T21:00:00Z')).toEqual({
      ok: false,
      code: 'UNDO_WINDOW_EXPIRED',
    });
  });

  it('refuses a vacancy without a Team Lead', () => {
    expect(undo('2027-05-11T09:00:00Z', { vacancyTeamLeadId: null })).toEqual({
      ok: false,
      code: 'VACANCY_HAS_NO_TEAM_LEAD',
    });
    expect(
      shownWithoutLead(closed('FAILED'), 'PROBATION_FAILED', '2027-05-11'),
    ).toEqual([]);
  });

  it.each([
    ['on the acceptance day', offer.answeredOn, []],
    ['before the acceptance day', '2027-02-19', []],
    ['a day after it', '2027-02-21', ['correct']],
  ])(
    'lists a correction for a start %s only if one is possible',
    (_n, start, listed) => {
      expect(
        probationActions(active(start), facts(), admin, noon('2027-03-02'))
          .map(({ action }) => action)
          .filter((action) => action === 'correct'),
      ).toEqual(listed);
    },
  );

  it('refuses an occupied group and an empty comment', () => {
    expect(undo('2027-05-11T09:00:00Z', { activeInGroup: true })).toEqual({
      ok: false,
      code: 'ACTIVE_APPLICATION_IN_GROUP',
    });
    expect(
      probationPlan(
        closed('FAILED'),
        { type: 'undo', comment: '' },
        facts({ stage: 'PROBATION_FAILED' }),
        admin,
        noon('2027-05-11'),
      ),
    ).toEqual({ ok: false, code: 'COMMENT_REQUIRED' });
  });
});

describe('correction without an accepted offer [PROB-05, D295]', () => {
  const run = (
    startDate: string,
    createdAt: string,
    patch: Partial<ProbationCase> = {},
  ) =>
    probationPlan(
      active(),
      { type: 'correct', startDate, comment: 'typo' },
      facts({
        acceptedOffer: null,
        applicationCreatedAt: new Date(createdAt),
        ...patch,
      }),
      admin,
      noon('2027-03-10'),
    );

  it.each([
    ['the day before', '2027-02-19', '2027-02-20T09:00:00Z', false],
    ['the same day', '2027-02-20', '2027-02-20T09:00:00Z', true],
    ['before Kyiv midnight', '2027-02-19', '2027-02-19T21:59:59.999Z', true],
    ['at Kyiv midnight', '2027-02-19', '2027-02-19T22:00:00Z', false],
  ])('start on %s', (_name, startDate, createdAt, allowed) => {
    expect(run(startDate, createdAt)).toMatchObject(
      allowed
        ? { ok: true, write: { startDate } }
        : { ok: false, code: 'DATE_BEFORE_APPLICATION' },
    );
  });

  it('keeps the acceptance day as the only limit with an offer', () => {
    expect(
      run('2027-02-20', '2027-02-25T09:00:00Z', { acceptedOffer: offer }),
    ).toMatchObject({ ok: true });
  });

  it.each([
    ['2027-02-28T09:00:00Z', ['correct']],
    ['2027-03-01T09:00:00Z', []],
  ])('lists the action for an application created %s', (createdAt, listed) => {
    const actions = probationActions(
      active(),
      facts({
        acceptedOffer: null,
        applicationCreatedAt: new Date(createdAt),
      }),
      new Set(['probation.correct']),
      noon('2027-03-10'),
    );
    expect(actions.map(({ action }) => action)).toEqual(listed);
  });
});
