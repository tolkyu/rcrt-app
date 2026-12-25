import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../server/domain/clock';
import {
  handoverStep,
  type ApplicationSourceType,
  type HandoverStep,
} from '../../../server/domain/routing/handover';
import {
  nextVacancy,
  rankGroup,
  type RoutingInput,
  type RoutingVacancy,
  type SkipReason,
  type TlRejection,
} from '../../../server/domain/routing/rank';

const clock = fixedClock(new Date('2027-01-11T12:00:00Z'));

const vacancy = (
  id: string,
  patch: Partial<RoutingVacancy> = {},
): RoutingVacancy => ({
  id,
  status: 'OPEN',
  deleted: false,
  teamLeadId: `lead-${id}`,
  teamLeadEligible: true,
  override: null,
  leadPriority: 0,
  headcount: 1,
  committedCount: 0,
  createdAt: new Date('2026-11-01T09:00:00Z'),
  ...patch,
});

const vasyl = vacancy('v1', { teamLeadId: 'vasyl', leadPriority: 0 });
const taras = vacancy('v2', { teamLeadId: 'taras', leadPriority: 1 });

const input = (
  vacancies: readonly RoutingVacancy[],
  patch: Partial<RoutingInput> = {},
): RoutingInput => ({
  vacancies,
  rejections: [],
  cooldownDays: 180,
  sourceVacancyId: null,
  ...patch,
});

const rejection = (teamLeadId: string, at: string): TlRejection => ({
  teamLeadId,
  rejectedAt: new Date(at),
});

const order = (vacancies: readonly RoutingVacancy[]) =>
  rankGroup(input(vacancies), clock).map(({ id }) => id);

const chosen = (value: RoutingInput, at = clock) =>
  nextVacancy(value, at)?.id ?? null;

function permutations<T>(items: readonly T[]): readonly (readonly T[])[] {
  if (items.length < 2) return [items];
  return items.flatMap((item, index) =>
    permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest]),
  );
}

describe('order of a routing group [ROUTE-01, ROUTE-02, ROUTE-10]', () => {
  it('puts the lower priority number first', () => {
    expect(order([taras, vasyl])).toEqual(['v1', 'v2']);
    expect(nextVacancy(input([taras, vasyl]), clock)).toEqual({
      id: 'v1',
      priority: 0,
      skip: null,
    });
  });

  it('breaks a priority tie by the earlier creation, then by id', () => {
    const older = vacancy('z', { createdAt: new Date('2026-10-01T00:00:00Z') });
    expect(order([vacancy('a'), older])).toEqual(['z', 'a']);
    expect(order([vacancy('b'), vacancy('a'), vacancy('c')])).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('ranks a Team Lead without a priority after every prioritised one', () => {
    const none = vacancy('a', {
      leadPriority: null,
      createdAt: new Date('2025-01-01T00:00:00Z'),
    });
    const last = vacancy('b', { leadPriority: 99 });
    expect(rankGroup(input([none, last]), clock)).toEqual([
      { id: 'b', priority: 99, skip: null },
      { id: 'a', priority: null, skip: null },
    ]);
  });

  it('orders Team Leads without a priority by creation and still routes to them', () => {
    const first = vacancy('b', {
      leadPriority: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    const second = vacancy('a', { leadPriority: null });
    expect(order([second, first])).toEqual(['b', 'a']);
    expect(chosen(input([second, first]))).toBe('b');
  });

  it('takes the vacancy override instead of the Team Lead priority', () => {
    const boosted = { ...taras, override: 0, createdAt: new Date(0) };
    expect(order([vasyl, boosted])).toEqual(['v2', 'v1']);
    expect(order([{ ...vasyl, override: 50 }, taras])).toEqual(['v2', 'v1']);
    expect(
      order([taras, vacancy('v3', { leadPriority: null, override: 0 })]),
    ).toEqual(['v3', 'v2']);
  });

  it('returns the same result for every input order', () => {
    const group = [
      vasyl,
      taras,
      vacancy('v3', { leadPriority: null }),
      vacancy('v4', { leadPriority: 1 }),
      vacancy('v5', { override: 0, status: 'ON_HOLD' }),
    ];
    const expected = rankGroup(input(group), clock);
    for (const shuffled of permutations(group))
      expect(rankGroup(input(shuffled), clock)).toEqual(expected);
  });

  it('does not reorder the caller list', () => {
    const group = [taras, vasyl];
    rankGroup(input(group), clock);
    expect(group).toEqual([taras, vasyl]);
  });

  it('follows the priorities of the current call', () => {
    expect(chosen(input([vasyl, taras]))).toBe('v1');
    expect(chosen(input([{ ...vasyl, leadPriority: 2 }, taras]))).toBe('v2');
    expect(chosen(input([{ ...vasyl, leadPriority: null }, taras]))).toBe('v2');
    expect(chosen(input([vasyl, { ...taras, override: 0 }]))).toBe('v1');
  });
});

describe('skips [ROUTE-07]', () => {
  const skips: readonly [string, Partial<RoutingVacancy>, SkipReason][] = [
    ['deleted', { deleted: true }, 'DELETED'],
    ['a draft', { status: 'DRAFT' }, 'NOT_OPEN'],
    ['on hold', { status: 'ON_HOLD' }, 'NOT_OPEN'],
    ['filled', { status: 'FILLED' }, 'NOT_OPEN'],
    ['cancelled', { status: 'CANCELLED' }, 'NOT_OPEN'],
    ['without a Team Lead', { teamLeadId: null }, 'NO_TEAM_LEAD'],
    ['with an inactive Team Lead', { teamLeadEligible: false }, 'NO_TEAM_LEAD'],
    ['full', { committedCount: 1 }, 'FULL'],
    ['over its headcount', { headcount: 2, committedCount: 3 }, 'FULL'],
  ];

  it.each(skips)('skips a vacancy that is %s', (_name, patch, skip) => {
    const group = input([{ ...vasyl, ...patch }, taras]);
    expect(rankGroup(group, clock)[0]).toEqual({
      id: 'v1',
      priority: 0,
      skip,
    });
    expect(chosen(group)).toBe('v2');
  });

  it('keeps a vacancy with a free seat', () => {
    expect(
      chosen(input([{ ...vasyl, headcount: 2, committedCount: 1 }, taras])),
    ).toBe('v1');
  });

  it('always skips the source vacancy, even without a cooldown', () => {
    const group = input([vasyl, taras], {
      sourceVacancyId: 'v1',
      cooldownDays: 0,
      rejections: [rejection('vasyl', '2027-01-11T12:00:00Z')],
    });
    expect(rankGroup(group, clock)[0]!.skip).toBe('SOURCE_VACANCY');
    expect(chosen(group)).toBe('v2');
  });

  it('lets a zero cooldown keep the other vacancies of the Team Lead', () => {
    expect(
      chosen(
        input([vasyl, vacancy('v3', { teamLeadId: 'vasyl' })], {
          sourceVacancyId: 'v1',
          cooldownDays: 0,
          rejections: [rejection('vasyl', '2027-01-11T12:00:00Z')],
        }),
      ),
    ).toBe('v3');
  });

  it('skips every vacancy of a Team Lead who rejected recently', () => {
    const group = input(
      [vasyl, vacancy('v3', { teamLeadId: 'vasyl' }), taras],
      {
        rejections: [rejection('vasyl', '2027-01-01T12:00:00Z')],
      },
    );
    expect(rankGroup(group, clock).map(({ id, skip }) => [id, skip])).toEqual([
      ['v1', 'REJECTED_RECENTLY'],
      ['v3', 'REJECTED_RECENTLY'],
      ['v2', null],
    ]);
  });

  it('counts the newest of several rejections in any order', () => {
    const rejections = [
      rejection('vasyl', '2025-01-01T12:00:00Z'),
      rejection('vasyl', '2027-01-01T12:00:00Z'),
    ];
    for (const list of permutations(rejections))
      expect(chosen(input([vasyl, taras], { rejections: list }))).toBe('v2');
  });

  it('returns none for an empty group', () => {
    expect(rankGroup(input([]), clock)).toEqual([]);
    expect(nextVacancy(input([]), clock)).toBeNull();
  });

  it('returns none when every vacancy is closed', () => {
    const group = [
      { ...vasyl, status: 'FILLED' as const },
      { ...taras, status: 'CANCELLED' as const },
    ];
    expect(chosen(input(group))).toBeNull();
  });

  it('returns none when every Team Lead rejected the candidate', () => {
    const rejections = [
      rejection('vasyl', '2026-12-01T12:00:00Z'),
      rejection('taras', '2027-01-10T12:00:00Z'),
    ];
    expect(chosen(input([vasyl, taras], { rejections }))).toBeNull();
  });
});

describe('180 full days in Europe/Kyiv [ROUTE-07, D188]', () => {
  const free = (rejectedAt: string, now: string, cooldownDays = 180) =>
    chosen(
      input([vasyl], {
        cooldownDays,
        rejections: [rejection('vasyl', rejectedAt)],
      }),
      fixedClock(new Date(now)),
    ) === 'v1';

  const cases: readonly [string, string, string, boolean][] = [
    ['day 179', '2027-01-11T10:00:00Z', '2027-07-09T20:59:59Z', false],
    [
      'the first Kyiv instant of day 180 (summer time)',
      '2027-01-11T10:00:00Z',
      '2027-07-09T21:00:00Z',
      true,
    ],
    [
      'the D188 example, the day before',
      '2026-12-20T10:00:00Z',
      '2027-06-17T20:59:59Z',
      false,
    ],
    [
      'the D188 example, day 180',
      '2026-12-20T10:00:00Z',
      '2027-06-17T21:00:00Z',
      true,
    ],
    [
      'a late UTC rejection counted on the next Kyiv day, too early',
      '2027-01-11T23:30:00Z',
      '2027-07-10T20:59:59Z',
      false,
    ],
    [
      'a late UTC rejection counted on the next Kyiv day, free',
      '2027-01-11T23:30:00Z',
      '2027-07-10T21:00:00Z',
      true,
    ],
    [
      'summer to winter time, the day before',
      '2027-07-01T12:00:00Z',
      '2027-12-27T21:59:59Z',
      false,
    ],
    [
      'summer to winter time, day 180',
      '2027-07-01T12:00:00Z',
      '2027-12-27T22:00:00Z',
      true,
    ],
  ];

  it.each(cases)('%s', (_name, rejectedAt, now, expected) => {
    expect(free(rejectedAt, now)).toBe(expected);
  });

  it('counts calendar days over the 23 and 25 hour days', () => {
    expect(free('2027-03-27T12:00:00Z', '2027-03-27T21:59:59Z', 1)).toBe(false);
    expect(free('2027-03-27T12:00:00Z', '2027-03-27T22:00:00Z', 1)).toBe(true);
    expect(free('2027-10-30T12:00:00Z', '2027-10-30T20:59:59Z', 1)).toBe(false);
    expect(free('2027-10-30T12:00:00Z', '2027-10-30T21:00:00Z', 1)).toBe(true);
  });

  it('uses the configured cooldown', () => {
    expect(free('2027-01-01T12:00:00Z', '2027-01-31T12:00:00Z', 30)).toBe(true);
    expect(free('2027-01-01T12:00:00Z', '2027-01-30T12:00:00Z', 30)).toBe(
      false,
    );
  });
});

describe('step after the hand-over [ROUTE-03, ROUTE-05, ROUTE-08, ROUTE-09]', () => {
  const facts = {
    teamLeadRejected: true,
    candidateAvailable: true,
    activeInGroup: false,
    hasNext: true,
    ownerEligible: true,
    autoRouting: true,
    sourceType: 'POSITION' as ApplicationSourceType,
  };
  const booleans = [true, false];
  const every = booleans.flatMap((teamLeadRejected) =>
    booleans.flatMap((candidateAvailable) =>
      booleans.flatMap((activeInGroup) =>
        booleans.flatMap((hasNext) =>
          booleans.flatMap((ownerEligible) =>
            booleans.flatMap((autoRouting) =>
              (['DIRECT', 'POSITION', 'ROUTED'] as const).map((sourceType) => ({
                teamLeadRejected,
                candidateAvailable,
                activeInGroup,
                hasNext,
                ownerEligible,
                autoRouting,
                sourceType,
              })),
            ),
          ),
        ),
      ),
    ),
  );

  it.each([
    ['a position application', {}, 'ROUTE'],
    ['a routed application', { sourceType: 'ROUTED' }, 'ROUTE'],
    ['a direct application', { sourceType: 'DIRECT' }, 'SUGGEST'],
    ['auto-routing off', { autoRouting: false }, 'PICK'],
    ['an owner who cannot keep it', { ownerEligible: false }, 'PICK_HEAD'],
    [
      'an ineligible owner before the switch',
      { ownerEligible: false, autoRouting: false, sourceType: 'DIRECT' },
      'PICK_HEAD',
    ],
    [
      'the switch before the direct source',
      { autoRouting: false, sourceType: 'DIRECT' },
      'PICK',
    ],
    ['another rejection', { teamLeadRejected: false }, 'NONE'],
    ['a candidate who is gone', { candidateAvailable: false }, 'NONE'],
    ['an active application in the group', { activeInGroup: true }, 'NONE'],
    ['nobody next', { hasNext: false }, 'NONE'],
  ] as const)('%s', (_name, patch, step: HandoverStep) => {
    expect(handoverStep({ ...facts, ...patch })).toBe(step);
  });

  it('does nothing whenever any gate is closed', () => {
    const closed = every.filter(
      (item) =>
        !item.teamLeadRejected ||
        !item.candidateAvailable ||
        item.activeInGroup ||
        !item.hasNext,
    );
    expect(closed).toHaveLength(180);
    for (const item of closed) expect(handoverStep(item)).toBe('NONE');
  });
});
