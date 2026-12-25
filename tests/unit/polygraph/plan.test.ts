import { describe, expect, it } from 'vitest';
import { POLYGRAPH_STATUSES } from '@/lib/polygraph-options';
import { STAGES, type VacancyStatus } from '@/server/authz/types';
import type {
  PolygraphAttemptFacts,
  PolygraphStatus,
} from '@/server/domain/polygraph/attempt';
import {
  polygraphPlan,
  type PolygraphCommand,
  type PolygraphFacts,
} from '@/server/domain/polygraph/plan';
import { at, attempt, clock, FUTURE, NOW, PAST } from './fixtures';

const open: PolygraphFacts = {
  stage: 'POLYGRAPH',
  vacancyStatus: 'OPEN',
  vacancyDeleted: false,
};

const schedule = {
  type: 'schedule',
  scheduledAt: at(86_400_000),
  city: 'Львів',
  address: 'вул. Нова, 2',
} as const;

const commands = {
  assign: { type: 'assign', handover: false },
  handover: { type: 'assign', handover: true },
  take: { type: 'take' },
  schedule,
  noShow: { type: 'noShow', comment: 'Не прийшов' },
  result: { type: 'result', comment: 'Висновок', hasFile: true },
  return: { type: 'return', comment: 'Не той файл' },
  confirm: { type: 'confirm' },
  notConfirm: { type: 'notConfirm', comment: 'Сумнів' },
  retake: { type: 'retake', comment: 'Ще раз' },
  reject: { type: 'reject', comment: 'Відмова' },
} as const satisfies Record<string, PolygraphCommand>;
type Name = keyof typeof commands;

const variants = {
  UNASSIGNED: attempt({ status: 'UNASSIGNED', hrUserId: null }),
  ASSIGNED: attempt(),
  UPCOMING: attempt({ status: 'SCHEDULED', scheduledAt: FUTURE }),
  STARTED: attempt({ status: 'SCHEDULED', scheduledAt: PAST }),
  NO_SHOW: attempt({ status: 'NO_SHOW', scheduledAt: PAST }),
  PENDING_REVIEW: attempt({
    status: 'PENDING_REVIEW',
    scheduledAt: PAST,
    result: { outcome: 'PASS', returnedAt: null },
  }),
  RESULT_RETURNED: attempt({
    status: 'RESULT_RETURNED',
    scheduledAt: PAST,
    result: { outcome: 'PASS', returnedAt: PAST },
  }),
  PASSED: attempt({ status: 'PASSED' }),
  FAILED: attempt({ status: 'FAILED' }),
  NOT_CONFIRMED: attempt({ status: 'NOT_CONFIRMED' }),
  CANCELLED: attempt({ status: 'CANCELLED', cancelledAt: PAST }),
} as const satisfies Record<string, PolygraphAttemptFacts>;
type Variant = keyof typeof variants;

type Expected = PolygraphStatus | [PolygraphStatus, 'OFFER' | 'REJECTED'];

const allowed: Record<Variant, Partial<Record<Name, Expected>>> = {
  UNASSIGNED: { assign: 'ASSIGNED', handover: 'ASSIGNED', take: 'ASSIGNED' },
  ASSIGNED: {
    assign: 'ASSIGNED',
    handover: 'ASSIGNED',
    schedule: 'SCHEDULED',
  },
  UPCOMING: {
    assign: 'SCHEDULED',
    handover: 'SCHEDULED',
    schedule: 'SCHEDULED',
  },
  STARTED: {
    assign: 'SCHEDULED',
    handover: 'SCHEDULED',
    noShow: 'NO_SHOW',
    result: 'PENDING_REVIEW',
  },
  NO_SHOW: { assign: 'NO_SHOW', handover: 'NO_SHOW', schedule: 'SCHEDULED' },
  PENDING_REVIEW: {
    handover: 'PENDING_REVIEW',
    return: 'RESULT_RETURNED',
    confirm: ['PASSED', 'OFFER'],
    notConfirm: 'NOT_CONFIRMED',
  },
  RESULT_RETURNED: {
    assign: 'RESULT_RETURNED',
    handover: 'RESULT_RETURNED',
    result: 'PENDING_REVIEW',
  },
  PASSED: {},
  FAILED: { retake: 'ASSIGNED', reject: ['FAILED', 'REJECTED'] },
  NOT_CONFIRMED: {
    retake: 'ASSIGNED',
    reject: ['NOT_CONFIRMED', 'REJECTED'],
  },
  CANCELLED: {},
};

const refusals: Partial<Record<`${Variant}.${Name}`, string>> = {
  'UNASSIGNED.schedule': 'POLYGRAPH_NOT_ASSIGNED',
  'ASSIGNED.take': 'STALE_STATE',
  'UPCOMING.take': 'STALE_STATE',
  'STARTED.take': 'STALE_STATE',
  'NO_SHOW.take': 'STALE_STATE',
  'PENDING_REVIEW.take': 'STALE_STATE',
  'RESULT_RETURNED.take': 'STALE_STATE',
  'UPCOMING.noShow': 'POLYGRAPH_NOT_STARTED',
  'UPCOMING.result': 'POLYGRAPH_NOT_STARTED',
  'STARTED.schedule': 'POLYGRAPH_STARTED',
};

const cells = (Object.keys(variants) as Variant[]).flatMap((variant) =>
  (Object.keys(commands) as Name[]).map((name) => [variant, name] as const),
);

describe('polygraphPlan transitions [POLY-01..05]', () => {
  it('has a variant for every stored status', () => {
    expect(new Set(Object.values(variants).map((v) => v.status))).toEqual(
      new Set(POLYGRAPH_STATUSES),
    );
  });

  it.each(cells)('%s × %s', (variant, name) => {
    const expected = allowed[variant][name];
    const plan = polygraphPlan(variants[variant], commands[name], open, clock);
    if (!expected) {
      expect(plan).toEqual({
        ok: false,
        code: refusals[`${variant}.${name}`] ?? 'INVALID_TRANSITION',
      });
      return;
    }
    const [to, stage] = Array.isArray(expected) ? expected : [expected, null];
    expect(plan).toEqual({ ok: true, to, stage });
  });

  it.each(Object.keys(commands) as Name[])(
    'refuses %s without an attempt or outside the stage',
    (name) => {
      const refused = { ok: false, code: 'INVALID_TRANSITION' };
      expect(polygraphPlan(null, commands[name], open, clock)).toEqual(refused);
      for (const stage of STAGES.filter((s) => s !== 'POLYGRAPH'))
        for (const facts of Object.values(variants))
          expect(
            polygraphPlan(facts, commands[name], { ...open, stage }, clock),
          ).toEqual(refused);
    },
  );
});

const failPending = attempt({
  status: 'PENDING_REVIEW',
  result: { outcome: 'FAIL', returnedAt: null },
});

const YES = 'ok';
const HOLD = 'VACANCY_ON_HOLD';
const SHUT = 'VACANCY_NOT_OPEN';

const vacancyTable: readonly [
  string,
  PolygraphAttemptFacts,
  PolygraphCommand,
  string,
  string,
  string,
  string,
][] = [
  ['first assign', variants.UNASSIGNED, commands.assign, YES, HOLD, YES, SHUT],
  ['take', variants.UNASSIGNED, commands.take, YES, HOLD, YES, SHUT],
  ['retake', variants.FAILED, commands.retake, YES, HOLD, YES, SHUT],
  ['reassign', variants.ASSIGNED, commands.assign, YES, YES, YES, YES],
  ['first schedule', variants.ASSIGNED, schedule, YES, HOLD, SHUT, SHUT],
  ['new date', variants.UPCOMING, schedule, YES, YES, YES, SHUT],
  ['after no-show', variants.NO_SHOW, schedule, YES, YES, YES, SHUT],
  ['no-show', variants.STARTED, commands.noShow, YES, YES, YES, YES],
  ['result', variants.STARTED, commands.result, YES, YES, YES, YES],
  ['return', variants.PENDING_REVIEW, commands.return, YES, YES, YES, YES],
  [
    'not confirm',
    variants.PENDING_REVIEW,
    commands.notConfirm,
    YES,
    YES,
    YES,
    YES,
  ],
  ['confirm fail', failPending, commands.confirm, YES, YES, YES, YES],
  [
    'confirm pass',
    variants.PENDING_REVIEW,
    commands.confirm,
    YES,
    HOLD,
    SHUT,
    SHUT,
  ],
  ['reject', variants.FAILED, commands.reject, YES, YES, YES, YES],
];

describe('vacancy status [D240]', () => {
  const statuses = ['OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'] as const;
  const outcome = (
    facts: PolygraphAttemptFacts,
    command: PolygraphCommand,
    vacancyStatus: VacancyStatus,
    vacancyDeleted = false,
  ) => {
    const plan = polygraphPlan(
      facts,
      command,
      { ...open, vacancyStatus, vacancyDeleted },
      clock,
    );
    return plan.ok ? YES : plan.code;
  };

  it.each(vacancyTable)('%s', (_name, facts, command, ...expected) => {
    expect(statuses.map((s) => outcome(facts, command, s))).toEqual(expected);
    expect(outcome(facts, command, 'OPEN', true)).toBe(expected[3]);
    expect(outcome(facts, command, 'DRAFT')).toBe(expected[3]);
  });
});

describe('required input and time limits [POLY-02, POLY-03, D254]', () => {
  const code = (
    facts: PolygraphAttemptFacts,
    command: PolygraphCommand,
    when = clock,
  ) => {
    const plan = polygraphPlan(facts, command, open, when);
    return plan.ok ? YES : plan.code;
  };

  it.each([
    [variants.STARTED, { ...commands.noShow, comment: ' ' }],
    [variants.STARTED, { ...commands.result, comment: '' }],
    [variants.PENDING_REVIEW, { ...commands.return, comment: '  ' }],
    [variants.PENDING_REVIEW, { ...commands.notConfirm, comment: '' }],
    [variants.FAILED, { ...commands.retake, comment: '' }],
    [variants.FAILED, { ...commands.reject, comment: '' }],
    [variants.ASSIGNED, { ...schedule, city: ' ' }],
    [variants.ASSIGNED, { ...schedule, address: '' }],
  ] as const)('requires the text %#', (facts, command) => {
    expect(code(facts, command)).toBe('INPUT_REQUIRED');
  });

  it('returns a result once per open return', () => {
    const returned = attempt({
      status: 'PENDING_REVIEW',
      result: { outcome: 'PASS', returnedAt: PAST },
    });
    for (const command of [
      commands.return,
      commands.confirm,
      commands.notConfirm,
    ])
      expect(code(returned, command)).toBe('INVALID_TRANSITION');
    expect(code(variants.RESULT_RETURNED, commands.return)).toBe(
      'INVALID_TRANSITION',
    );
    expect(code(variants.PENDING_REVIEW, commands.return)).toBe(YES);
    expect(code(attempt({ status: 'PENDING_REVIEW' }), commands.return)).toBe(
      'INVALID_TRANSITION',
    );
  });

  it('needs a file for the first result only', () => {
    const noFile = { ...commands.result, hasFile: false };
    expect(code(variants.STARTED, noFile)).toBe('FILE_REQUIRED');
    expect(code(variants.RESULT_RETURNED, noFile)).toBe(YES);
  });

  it.each([
    [-1, 'POLYGRAPH_NOT_STARTED', YES],
    [0, YES, 'POLYGRAPH_STARTED'],
    [1, YES, 'POLYGRAPH_STARTED'],
  ] as const)('at start %+d ms', (offset, record, reschedule) => {
    const facts = attempt({ status: 'SCHEDULED', scheduledAt: at(-offset) });
    expect(code(facts, commands.noShow)).toBe(record);
    expect(code(facts, commands.result)).toBe(record);
    expect(code(facts, schedule)).toBe(reschedule);
  });

  it('refuses a past or present time and an unchanged session', () => {
    for (const scheduledAt of [PAST, NOW])
      expect(code(variants.ASSIGNED, { ...schedule, scheduledAt })).toBe(
        'TIME_IN_PAST',
      );
    const same = {
      type: 'schedule',
      scheduledAt: FUTURE,
      city: 'Київ',
      address: 'вул. Тестова, 1',
    } as const;
    expect(code(variants.UPCOMING, same)).toBe('NOTHING_CHANGED');
    for (const change of [
      { scheduledAt: at(120_000) },
      { city: 'Одеса' },
      { address: 'вул. Інша, 3' },
    ])
      expect(code(variants.UPCOMING, { ...same, ...change })).toBe(YES);
  });
});
