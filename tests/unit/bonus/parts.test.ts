import { describe, expect, it } from 'vitest';
import { fixedClock } from '@/server/domain/clock';
import { planPartWrites } from '@/server/domain/bonus/parts';
import type {
  BonusFacts,
  PartKind,
  PartRow,
  PartState,
  PartWrite,
} from '@/server/domain/bonus/types';
import { ownPassFrom } from '@/server/domain/probation/period';
import { kyivDate } from '@/lib/kyiv-date';

const noon = (day: string) => new Date(`${day}T10:00:00Z`);

const TERMS = { amountMinor: 100_000n, scheme: 'SPLIT_30_70' } as const;
const FULL = { amountMinor: 100_000n, scheme: 'FULL' } as const;

const base: BonusFacts = {
  stage: 'OFFER',
  terms: TERMS,
  ownerId: 'recruiter-a',
  ownerIsAdmin: false,
  reassignments: [],
  addedOn: '2026-10-01',
  fixedOn: '2026-10-01',
  acceptedOffer: { startOn: '2026-11-02', days: 90 },
  probation: null,
  formerEmployee: false,
  formerEmployeeLeftOn: null,
  priorProbationEndedOn: null,
};

type Probation = NonNullable<BonusFacts['probation']>;

const active: Probation = {
  status: 'ACTIVE',
  startDate: '2026-11-02',
  plannedEndDate: '2027-01-30',
  actualEndDate: null,
  closedAt: null,
};

const running = (over: Partial<BonusFacts> = {}): BonusFacts => ({
  ...base,
  stage: 'PROBATION',
  probation: active,
  ...over,
});

const passed = (
  endOn: string,
  closedOn: string,
  over: Partial<Probation> = {},
): BonusFacts =>
  running({
    stage: 'PROBATION_PASSED',
    probation: {
      ...active,
      status: 'PASSED',
      actualEndDate: endOn,
      closedAt: noon(closedOn),
      ...over,
    },
  });

const failed = (on: string, over: Partial<BonusFacts> = {}): BonusFacts =>
  running({
    stage: 'PROBATION_FAILED',
    probation: {
      ...active,
      status: 'FAILED',
      actualEndDate: on,
      closedAt: noon(on),
    },
    ...over,
  });

function apply(
  rows: readonly PartRow[],
  writes: readonly PartWrite[],
): readonly PartRow[] {
  return writes.reduce<readonly PartRow[]>((current, write) => {
    const kind = write.type === 'delete' ? write.kind : write.part.kind;
    const others = current.filter((row) => row.kind !== kind);
    return write.type === 'delete' ? others : [...others, write.part];
  }, rows);
}

function sync(facts: BonusFacts, rows: readonly PartRow[], on: string) {
  const clock = fixedClock(noon(on));
  const writes = planPartWrites(facts, rows, clock);
  const next = apply(rows, writes);
  expect(planPartWrites(facts, next, clock)).toEqual([]);
  return { writes, rows: next };
}

const byKind = (rows: readonly PartRow[]) =>
  [...rows].sort((a, b) => a.kind.localeCompare(b.kind));

const view = (rows: readonly PartRow[]) =>
  byKind(rows).map((row) => [
    row.kind,
    row.state,
    Number(row.amountMinor) / 100,
    row.state === 'EARNED' || row.state === 'PAID'
      ? row.earnedOn
      : row.expectedOn,
  ]);

const planned = () => sync(base, [], '2026-10-20').rows;

const withState = (
  rows: readonly PartRow[],
  kind: PartKind,
  state: PartState,
) => rows.map((row) => (row.kind === kind ? { ...row, state } : row));

const BOTH_PLANNED = [
  ['DAY_30', 'PLANNED', 300, '2026-12-02'],
  ['PASS', 'PLANNED', 700, '2027-01-30'],
];
const BOTH_CANCELLED = [
  ['DAY_30', 'CANCELLED', 300, '2026-12-02'],
  ['PASS', 'CANCELLED', 700, '2027-01-30'],
];
const FIRST_EARNED = [
  ['DAY_30', 'EARNED', 300, '2026-12-02'],
  ['PASS', 'PLANNED', 700, '2027-01-30'],
];
const FIRST_EARNED_REST_CANCELLED = [
  ['DAY_30', 'EARNED', 300, '2026-12-02'],
  ['PASS', 'CANCELLED', 700, '2027-01-30'],
];

describe('planPartWrites: STORY-BONUS-07-1 [BONUS-02, BONUS-06, BONUS-07, BONUS-10]', () => {
  it.each<[string, Partial<BonusFacts>]>([
    ['new', { stage: 'NEW', acceptedOffer: null }],
    ['polygraph', { stage: 'POLYGRAPH', acceptedOffer: null }],
    ['offer sent', { stage: 'OFFER', acceptedOffer: null }],
    ['stale offer before the stage', { stage: 'POLYGRAPH' }],
    [
      'probation without any period',
      { stage: 'PROBATION', acceptedOffer: null },
    ],
  ])('row 1: %s has no parts', (_name, over) => {
    expect(sync({ ...base, ...over }, [], '2026-10-20').writes).toEqual([]);
  });

  it('row 2: accepted offer gives both parts as expected', () => {
    const { writes, rows } = sync(base, [], '2026-10-20');
    expect(writes.map((write) => write.type)).toEqual(['insert', 'insert']);
    expect(view(rows)).toEqual(BOTH_PLANNED);
    expect(rows.every((row) => row.recipientId === null)).toBe(true);
  });

  it('row 3: the first day with another date moves the expected dates', () => {
    const facts = running({
      probation: {
        ...active,
        startDate: '2026-11-09',
        plannedEndDate: '2027-02-06',
      },
    });
    expect(view(sync(facts, planned(), '2026-11-09').rows)).toEqual([
      ['DAY_30', 'PLANNED', 300, '2026-12-09'],
      ['PASS', 'PLANNED', 700, '2027-02-06'],
    ]);
  });

  it.each<[string, Partial<BonusFacts>]>([
    ['move back to polygraph', { stage: 'POLYGRAPH', acceptedOffer: null }],
    ['a new offer version', { stage: 'OFFER', acceptedOffer: null }],
  ])('row 4: %s removes parts, a new acceptance restores', (_name, over) => {
    const back = sync({ ...base, ...over }, planned(), '2026-10-25');
    expect(back.writes).toEqual([
      { type: 'delete', kind: 'DAY_30' },
      { type: 'delete', kind: 'PASS' },
    ]);
    expect(view(sync(base, back.rows, '2026-10-26').rows)).toEqual(
      BOTH_PLANNED,
    );
  });

  it.each<[string, Partial<BonusFacts>]>([
    ['rejection', { stage: 'REJECTED' }],
    ['self-withdrawal', { stage: 'WITHDRAWN' }],
    ['no-show after the date', { stage: 'REJECTED' }],
    [
      'rejection without offer facts',
      { stage: 'REJECTED', acceptedOffer: null },
    ],
  ])('row 5: %s cancels both', (_name, over) => {
    const { rows } = sync({ ...base, ...over }, planned(), '2026-12-20');
    expect(view(rows)).toEqual(BOTH_CANCELLED);
    expect(rows.map((row) => row.recipientId)).toEqual([
      'recruiter-a',
      'recruiter-a',
    ]);
    expect(rows[0]?.cancelledAt).toEqual(noon('2026-12-20'));
  });

  it.each<[number, string, unknown]>([
    [6, '2026-11-21', BOTH_CANCELLED],
    [7, '2026-12-16', FIRST_EARNED_REST_CANCELLED],
    [8, '2026-12-01', BOTH_CANCELLED],
    [9, '2026-12-02', FIRST_EARNED_REST_CANCELLED],
  ])('row %i: fail on %s', (_row, on, expected) => {
    expect(view(sync(failed(on), planned(), on).rows)).toEqual(expected);
  });

  it('row 10: pass on day 31 earns both on that day', () => {
    const { rows } = sync(
      passed('2026-12-02', '2026-12-02'),
      planned(),
      '2026-12-02',
    );
    expect(view(rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-12-02'],
      ['PASS', 'EARNED', 700, '2026-12-02'],
    ]);
  });

  it('row 11: an override pass on day 20 waits for day 31', () => {
    const facts = passed('2026-11-21', '2026-11-21');
    const early = sync(facts, planned(), '2026-11-21');
    expect(view(early.rows)).toEqual([
      ['DAY_30', 'PLANNED', 300, '2026-12-02'],
      ['PASS', 'PLANNED', 700, '2026-12-02'],
    ]);
    expect(sync(facts, early.rows, '2026-12-01').writes).toEqual([]);
    expect(view(sync(facts, early.rows, '2026-12-05').rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-12-02'],
      ['PASS', 'EARNED', 700, '2026-12-02'],
    ]);
  });

  const short = { ...active, plannedEndDate: '2026-12-01' };

  it('row 12: 30-day probation without confirmation earns only part 1', () => {
    const { rows } = sync(
      running({ probation: short }),
      planned(),
      '2026-12-02',
    );
    expect(view(rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-12-02'],
      ['PASS', 'PLANNED', 700, '2026-12-01'],
    ]);
  });

  it('row 12: 30-day probation confirmed later earns on the confirm day', () => {
    const facts = passed('2026-12-01', '2026-12-04', {
      plannedEndDate: '2026-12-01',
    });
    expect(view(sync(facts, planned(), '2026-12-04').rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-12-02'],
      ['PASS', 'EARNED', 700, '2026-12-04'],
    ]);
  });

  it('row 13: an undone rejection returns the parts', () => {
    const rejected = sync(
      { ...base, stage: 'REJECTED' },
      planned(),
      '2026-10-22',
    );
    const undone = sync(base, rejected.rows, '2026-10-23');
    expect(view(undone.rows)).toEqual(BOTH_PLANNED);
    expect(
      undone.rows.every((row) => !row.cancelledAt && !row.recipientId),
    ).toBe(true);
  });

  it('row 13: a reached date is earned at once after an undo', () => {
    const cancelled = sync(failed('2026-11-21'), planned(), '2026-11-21');
    expect(view(sync(running(), cancelled.rows, '2026-12-03').rows)).toEqual(
      FIRST_EARNED,
    );
  });

  it('row 14: an undone fail keeps the earned part', () => {
    const gone = sync(failed('2026-12-16'), planned(), '2026-12-16');
    const undone = sync(running(), gone.rows, '2026-12-18');
    expect(undone.writes).toHaveLength(1);
    expect(view(undone.rows)).toEqual(FIRST_EARNED);
  });

  const passedRows = () =>
    sync(passed('2026-12-16', '2026-12-16'), planned(), '2026-12-16').rows;

  it('row 15: an undone pass reopens the unpaid part in one write', () => {
    const undone = sync(running(), passedRows(), '2026-12-17');
    expect(undone.writes).toHaveLength(1);
    expect(view(undone.rows)).toEqual(FIRST_EARNED);
    expect(
      undone.rows.find((row) => row.kind === 'PASS')?.recipientId,
    ).toBeNull();
  });

  it('row 15: a paid part stays after an undone pass', () => {
    const paid = withState(passedRows(), 'PASS', 'PAID');
    expect(sync(running(), paid, '2026-12-17').writes).toEqual([]);
  });

  it('row 15: an undone early pass with unchanged date is one write', () => {
    const rows = withState(planned(), 'PASS', 'EARNED');
    expect(sync(running(), rows, '2026-11-10').writes).toEqual([
      {
        type: 'update',
        part: expect.objectContaining({ kind: 'PASS', state: 'PLANNED' }),
      },
    ]);
  });

  it('row 15: an undone override pass returns the expected date in one write', () => {
    const facts = passed('2026-11-21', '2026-11-21');
    const earned = sync(facts, planned(), '2026-12-02').rows;
    const undone = sync(running(), earned, '2026-12-03');
    expect(undone.writes).toHaveLength(1);
    expect(view(undone.rows)).toEqual(FIRST_EARNED);
  });

  it.each<[string, Partial<BonusFacts>, string[]]>([
    ['a later former-employee flag', { formerEmployee: true }, ['CANCELLED']],
    ['no terms', { terms: null }, []],
  ])('row 15 with %s reopens before the next step', (_name, over, left) => {
    const { writes, rows } = sync(
      running(over),
      passedRows().filter((row) => row.kind === 'PASS'),
      '2026-12-17',
    );
    expect(writes[0]).toMatchObject({
      type: 'update',
      part: { state: 'PLANNED', earnedOn: null },
    });
    expect(writes).toHaveLength(2);
    expect(rows.map((row) => row.state)).toEqual(left);
  });

  it('row 16: a start corrected earlier moves dates and earns part 1', () => {
    const facts = running({
      probation: {
        ...active,
        startDate: '2026-10-26',
        plannedEndDate: '2027-01-23',
      },
    });
    expect(view(sync(facts, planned(), '2026-11-10').rows)).toEqual([
      ['DAY_30', 'PLANNED', 300, '2026-11-25'],
      ['PASS', 'PLANNED', 700, '2027-01-23'],
    ]);
    expect(view(sync(facts, planned(), '2026-12-11').rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-11-25'],
      ['PASS', 'PLANNED', 700, '2027-01-23'],
    ]);
  });

  it('row 17: the 100% scheme has one part earned only by the pass', () => {
    const offered = sync({ ...base, terms: FULL }, [], '2026-10-20').rows;
    expect(view(offered)).toEqual([['PASS', 'PLANNED', 1000, '2027-01-30']]);
    const late = sync(running({ terms: FULL }), offered, '2026-12-20');
    expect(late.writes).toEqual([]);
    expect(
      view(
        sync(failed('2026-12-20', { terms: FULL }), offered, '2026-12-20').rows,
      ),
    ).toEqual([['PASS', 'CANCELLED', 1000, '2027-01-30']]);
    const done = { ...passed('2026-12-20', '2026-12-20'), terms: FULL };
    expect(view(sync(done, offered, '2026-12-20').rows)).toEqual([
      ['PASS', 'EARNED', 1000, '2026-12-20'],
    ]);
  });
});

describe('planPartWrites: ADR-032 §4.2 state machine', () => {
  const paid = () =>
    withState(
      sync(failed('2026-12-16'), planned(), '2026-12-16').rows,
      'DAY_30',
      'PAID',
    );
  const cancelled = () =>
    sync({ ...base, stage: 'REJECTED' }, planned(), '2026-10-22').rows;

  const cases: [string, BonusFacts][] = [
    ['no terms', running({ terms: null })],
    ['rehire blocked', running({ formerEmployee: true })],
    ['before accepted offer', { ...base, stage: 'POLYGRAPH' }],
    ['probation', running()],
    ['passed', passed('2026-12-16', '2026-12-16')],
    ['rejected', { ...base, stage: 'REJECTED' }],
    ['withdrawn', { ...base, stage: 'WITHDRAWN' }],
    ['failed', failed('2026-12-16')],
  ];

  it.each(cases)('%s keeps earned and paid rows', (_name, facts) => {
    const rows = withState(paid(), 'PASS', 'PAID');
    expect(sync(facts, rows, '2026-12-20').writes).toEqual([]);
    const earned = rows
      .filter((row) => row.kind === 'DAY_30')
      .map((row): PartRow => ({ ...row, state: 'EARNED' }));
    const untouched = sync(facts, earned, '2026-12-20').rows;
    expect(untouched).toContain(earned[0]);
  });

  it.each(cases.filter(([name]) => !['probation', 'passed'].includes(name)))(
    '%s keeps cancelled rows',
    (name, facts) => {
      const { writes } = sync(facts, cancelled(), '2026-10-23');
      expect(writes).toMatchObject(
        name === 'failed'
          ? [{ type: 'update', part: { kind: 'DAY_30', state: 'EARNED' } }]
          : [],
      );
    },
  );

  it('no terms deletes planned rows', () => {
    expect(
      sync(running({ terms: null }), planned(), '2026-12-20').rows,
    ).toEqual([]);
  });

  it('a passed probation earns cancelled rows', () => {
    const { rows } = sync(
      passed('2026-12-16', '2026-12-16'),
      cancelled(),
      '2026-12-16',
    );
    expect(rows.map((row) => row.state)).toEqual(['EARNED', 'EARNED']);
  });

  it('a passed probation inserts missing rows as earned', () => {
    const { writes, rows } = sync(
      passed('2026-12-16', '2026-12-16'),
      [],
      '2026-12-16',
    );
    expect(writes.map((write) => write.type)).toEqual(['insert', 'insert']);
    expect(rows.map((row) => row.state)).toEqual(['EARNED', 'EARNED']);
  });

  it('a failed probation with a due part 1 inserts only that part', () => {
    const { rows } = sync(failed('2026-12-16'), [], '2026-12-16');
    expect(view(rows)).toEqual([['DAY_30', 'EARNED', 300, '2026-12-02']]);
  });

  it.each([failed('2026-11-21'), { ...base, stage: 'REJECTED' as const }])(
    'a closed application with nothing due gets no rows',
    (facts) => {
      expect(sync(facts, [], '2026-12-20').writes).toEqual([]);
    },
  );

  it('a failed probation without a close time uses now', () => {
    const facts = failed('2026-12-16', {
      probation: { ...active, status: 'FAILED' },
    });
    expect(view(sync(facts, planned(), '2026-12-16').rows)).toEqual(
      FIRST_EARNED_REST_CANCELLED,
    );
  });

  it('a pass without an actual end date uses the planned end', () => {
    const facts = passed('2027-01-30', '2027-02-02', { actualEndDate: null });
    expect(view(sync(facts, planned(), '2027-02-02').rows)[1]).toEqual([
      'PASS',
      'EARNED',
      700,
      '2027-01-30',
    ]);
  });

  it('a part that the scheme no longer has is dropped or cancelled', () => {
    const open = sync({ ...base, terms: FULL }, planned(), '2026-10-22');
    expect(view(open.rows)).toEqual([['PASS', 'PLANNED', 1000, '2027-01-30']]);
    const closed = sync(
      { ...base, terms: FULL, stage: 'REJECTED' },
      planned(),
      '2026-10-22',
    );
    expect(closed.rows.map((row) => row.state)).toEqual([
      'CANCELLED',
      'CANCELLED',
    ]);
    const already = cancelled().filter((row) => row.kind === 'DAY_30');
    expect(
      sync({ ...base, terms: FULL }, already, '2026-10-23').rows,
    ).toContain(already[0]);
  });

  it('a planned row follows a changed amount', () => {
    const facts = { ...base, terms: { ...TERMS, amountMinor: 200_000n } };
    expect(
      sync(facts, planned(), '2026-10-22').rows.map((row) => row.amountMinor),
    ).toEqual([60_000n, 140_000n]);
  });
});

describe('planPartWrites: daily job and launch [BONUS-04, BONUS-15, BONUS-21]', () => {
  it('earns part 1 on day 31 and not on day 30', () => {
    expect(sync(running(), planned(), '2026-12-01').writes).toEqual([]);
    const { rows } = sync(running(), planned(), '2026-12-02');
    expect(view(rows)).toEqual(FIRST_EARNED);
    expect(rows.find((row) => row.kind === 'DAY_30')?.recipientId).toBe(
      'recruiter-a',
    );
  });

  it('catches up missed days with the due date', () => {
    expect(view(sync(running(), planned(), '2026-12-05').rows)).toEqual(
      FIRST_EARNED,
    );
  });

  it('keeps the earned part with the old owner after a reassignment', () => {
    const first = sync(running(), planned(), '2026-12-11');
    const done = sync(
      { ...passed('2027-01-30', '2027-01-30'), ownerId: 'recruiter-b' },
      first.rows,
      '2027-01-30',
    );
    expect(
      Object.fromEntries(done.rows.map((row) => [row.kind, row.recipientId])),
    ).toEqual({ DAY_30: 'recruiter-a', PASS: 'recruiter-b' });
  });

  it('never dates a launch part before the fill day', () => {
    const facts = running({ fixedOn: '2026-12-16' });
    expect(view(sync(facts, [], '2026-12-16').rows)).toEqual([
      ['DAY_30', 'EARNED', 300, '2026-12-16'],
      ['PASS', 'PLANNED', 700, '2027-01-30'],
    ]);
  });

  it.each([
    ['before the earned day', '2026-12-01', 'recruiter-b'],
    ['on the earned day', '2026-12-02', 'recruiter-b'],
    ['after the earned day', '2026-12-03', 'recruiter-a'],
  ])('pays the owner of the earned day, reassigned %s', (_when, on, owner) => {
    const facts = running({
      ownerId: 'recruiter-b',
      reassignments: [{ on, from: 'recruiter-a', fromIsAdmin: false }],
    });
    expect(byKind(sync(facts, planned(), '2026-12-10').rows)).toMatchObject([
      { kind: 'DAY_30', state: 'EARNED', recipientId: owner },
      { kind: 'PASS', state: 'PLANNED' },
    ]);
  });

  it.each([
    ['2025-10-01', 2],
    ['2025-10-02', 0],
    ['2026-09-30', 0],
  ])(
    'counts an earlier probation that ended on %s as a former employee mark',
    (endedOn, expected) => {
      const facts = { ...base, priorProbationEndedOn: endedOn };
      expect(sync(facts, [], '2026-10-20').rows).toHaveLength(expected);
    },
  );

  it('cancels and revives parts with the earlier probation', () => {
    const blocked = sync(
      running({ priorProbationEndedOn: '2026-09-01' }),
      planned(),
      '2026-11-10',
    ).rows;
    expect(blocked.map((row) => row.state)).toEqual(['CANCELLED', 'CANCELLED']);
    expect(
      sync(running(), blocked, '2026-11-11').rows.map((row) => row.state),
    ).toEqual(['PLANNED', 'PLANNED']);
  });

  it('applies the Admin rule to the owner of the earned day', () => {
    const facts = running({
      reassignments: [
        { on: '2026-12-05', from: 'admin-a', fromIsAdmin: true },
        { on: '2026-12-08', from: 'recruiter-c', fromIsAdmin: false },
      ],
    });
    expect(byKind(sync(facts, planned(), '2026-12-10').rows)[0]).toMatchObject({
      state: 'CANCELLED',
      recipientId: 'admin-a',
      recipientIsAdmin: true,
    });
  });

  it('cancels a due part of an Admin owner and leaves it cancelled', () => {
    const facts = running({ ownerIsAdmin: true });
    const { rows } = sync(facts, planned(), '2026-12-02');
    expect(view(rows)).toEqual([
      ['DAY_30', 'CANCELLED', 300, '2026-12-02'],
      ['PASS', 'PLANNED', 700, '2027-01-30'],
    ]);
    expect(sync(facts, rows, '2026-12-09').writes).toEqual([]);
    const moved = running({
      ownerIsAdmin: true,
      probation: { ...active, plannedEndDate: '2027-01-20' },
    });
    expect(sync(moved, rows, '2026-12-09').writes).toHaveLength(1);
  });

  it('inserts cancelled rows for an Admin owner after a pass', () => {
    const facts = {
      ...passed('2026-12-16', '2026-12-16'),
      ownerIsAdmin: true,
    };
    expect(sync(facts, [], '2026-12-16').rows.map((row) => row.state)).toEqual([
      'CANCELLED',
      'CANCELLED',
    ]);
  });
});

describe('planPartWrites: former employee [BONUS-11, D316]', () => {
  it.each<[string | null, string, number]>([
    ['2025-11-02', '2026-11-01', 0],
    ['2025-11-02', '2026-11-02', 2],
    [null, '2026-11-02', 0],
  ])('left %s, added %s → %i parts', (leftOn, addedOn, count) => {
    const facts = {
      ...base,
      addedOn,
      formerEmployee: true,
      formerEmployeeLeftOn: leftOn,
    };
    expect(sync(facts, [], '2026-11-02').rows).toHaveLength(count);
  });

  it('a later flag cancels unearned parts and clearing returns them', () => {
    const flagged = sync(
      running({ formerEmployee: true }),
      planned(),
      '2026-11-10',
    );
    expect(view(flagged.rows)).toEqual(BOTH_CANCELLED);
    expect(view(sync(running(), flagged.rows, '2026-11-12').rows)).toEqual(
      BOTH_PLANNED,
    );
  });
});

describe('planPartWrites: dates and amounts [BONUS-18, D303]', () => {
  it.each<[bigint, bigint[]]>([
    [100_100n, [30_030n, 70_070n]],
    [100n, [30n, 70n]],
    [33_300n, [9_990n, 23_310n]],
  ])('splits %s without losing a cent', (amountMinor, shares) => {
    const facts = { ...base, terms: { ...TERMS, amountMinor } };
    expect(
      sync(facts, [], '2026-10-20').rows.map((row) => row.amountMinor),
    ).toEqual(shares);
  });

  it.each<[string, string, string]>([
    ['2026-10-01', '2026-10-30T21:59:00Z', '2026-10-30T22:00:00Z'],
    ['2027-03-01', '2027-03-30T20:59:00Z', '2027-03-30T21:00:00Z'],
  ])(
    'start %s turns day 31 at Kyiv midnight across a clock change',
    (startDate, before, after) => {
      const facts = running({
        probation: { ...active, startDate, plannedEndDate: '2027-05-30' },
      });
      const state = (at: string) =>
        planPartWrites(facts, [], fixedClock(new Date(at)))
          .flatMap((write) => (write.type === 'delete' ? [] : [write.part]))
          .find((part) => part.kind === 'DAY_30');
      expect(state(before)?.state).toBe('PLANNED');
      expect(state(after)).toMatchObject({
        state: 'EARNED',
        earnedOn: kyivDate(new Date(after)),
      });
      expect(state(after)?.earnedOn).toBe(
        ownPassFrom({ startDate, days: 90, plannedEndDate: '2027-05-30' }),
      );
    },
  );
});

describe('planPartWrites: Admin owner on the due day [BONUS-04, D51]', () => {
  const lost = () =>
    sync(running({ ownerIsAdmin: true }), planned(), '2026-12-02').rows;
  const day30 = (rows: readonly PartRow[]) =>
    rows.find((row) => row.kind === 'DAY_30');

  it('marks who lost the part', () => {
    expect(day30(lost())).toMatchObject({
      state: 'CANCELLED',
      recipientIsAdmin: true,
    });
  });

  it.each<[string, BonusFacts]>([
    ['reassigned to B', running({ ownerId: 'recruiter-b' })],
    [
      'reassigned to B, then passed',
      { ...passed('2027-01-30', '2027-01-30'), ownerId: 'recruiter-b' },
    ],
    ['the same owner lost the Admin role', running()],
    [
      'reassigned to B, then failed',
      failed('2026-12-16', { ownerId: 'recruiter-b' }),
    ],
  ])('never revives part 1: %s', (_name, facts) => {
    const writes = sync(facts, lost(), '2027-01-30').writes;
    expect(
      writes.filter(
        (write) => write.type !== 'delete' && write.part.kind === 'DAY_30',
      ),
    ).toEqual([]);
  });

  it('lets B earn when reassigned before day 31', () => {
    const before = sync(
      running({ ownerIsAdmin: true }),
      planned(),
      '2026-11-20',
    ).rows;
    const after = sync(
      running({ ownerId: 'recruiter-b' }),
      before,
      '2026-12-02',
    ).rows;
    expect(day30(after)).toMatchObject({
      state: 'EARNED',
      recipientId: 'recruiter-b',
      recipientIsAdmin: false,
    });
  });

  it('revives a part an Admin owner lost before day 31', () => {
    const early = sync(
      { ...base, stage: 'REJECTED', ownerIsAdmin: true },
      planned(),
      '2026-10-22',
    ).rows;
    expect(view(sync(running(), early, '2026-12-02').rows)).toEqual(
      FIRST_EARNED,
    );
  });
});

describe('planPartWrites: mark cleared after a fail [BONUS-11, D316]', () => {
  it('earns part 1 that was due before the fail', () => {
    const marked = sync(
      running({ formerEmployee: true }),
      planned(),
      '2026-11-11',
    ).rows;
    const gone = sync(
      failed('2026-12-16', { formerEmployee: true }),
      marked,
      '2026-12-16',
    );
    expect(gone.writes).toEqual([]);
    const cleared = sync(failed('2026-12-16'), gone.rows, '2026-12-20');
    expect(view(cleared.rows)).toEqual(FIRST_EARNED_REST_CANCELLED);
  });

  it('keeps a fail on day 20 cancelled for ever', () => {
    const gone = sync(failed('2026-11-21'), planned(), '2026-11-21').rows;
    expect(sync(failed('2026-11-21'), gone, '2027-06-01').writes).toEqual([]);
  });
});
