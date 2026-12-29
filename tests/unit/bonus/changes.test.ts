import { describe, expect, it } from 'vitest';
import type { VacancyStatus } from '@/server/authz/types';
import {
  changeRefusal,
  nextVacancyChangeOn,
} from '@/server/domain/bonus/changes';
import type {
  BonusSnapshot,
  ChangeFacts,
  ProposedChange,
} from '@/server/domain/bonus/types';
import { fixedClock } from '@/server/domain/clock';

const clock = fixedClock(new Date('2026-12-29T10:00:00Z'));
const positionNow: BonusSnapshot = {
  override: false,
  amountMinor: 100000n,
  scheme: 'FULL',
};
const vacancyNow: BonusSnapshot = {
  override: false,
  amountMinor: null,
  scheme: null,
};

type VacancyFacts = Extract<ChangeFacts, { target: 'VACANCY' }>;
type PositionFacts = Extract<ChangeFacts, { target: 'POSITION' }>;
const vacancy = (patch: Partial<VacancyFacts> = {}): VacancyFacts => ({
  target: 'VACANCY',
  current: vacancyNow,
  pendingRequest: false,
  status: 'OPEN',
  deleted: false,
  positionScheme: 'FULL',
  lastApprovedAt: null,
  ...patch,
});
const position = (patch: Partial<PositionFacts> = {}): PositionFacts => ({
  target: 'POSITION',
  current: positionNow,
  pendingRequest: false,
  ...patch,
});
const change = (
  expected: BonusSnapshot,
  patch: Partial<ProposedChange> = {},
): ProposedChange => ({
  intent: 'DIRECT',
  mode: 'SET',
  scheme: null,
  expected,
  ...patch,
});
const codeOf = (facts: ChangeFacts, proposed: ProposedChange, at = clock) =>
  changeRefusal(facts, proposed, at)?.code ?? null;

describe('nextVacancyChangeOn [BONUS-16, D16]', () => {
  it.each<[string, string]>([
    ['2026-10-02T12:00:00Z', '2026-12-02'],
    ['2026-12-29T12:00:00Z', '2027-02-28'],
    ['2026-12-31T12:00:00Z', '2027-02-28'],
    ['2027-12-29T12:00:00Z', '2028-02-29'],
    ['2027-07-31T12:00:00Z', '2027-09-30'],
    ['2026-11-30T12:00:00Z', '2027-01-30'],
    ['2027-01-28T22:30:00Z', '2027-03-29'],
    ['2027-01-28T21:30:00Z', '2027-03-28'],
    ['2027-03-28T20:30:00Z', '2027-05-28'],
    ['2027-03-28T21:30:00Z', '2027-05-29'],
    ['2027-10-31T21:30:00Z', '2027-12-31'],
    ['2027-10-31T22:30:00Z', '2028-01-01'],
  ])('approved at %s opens on %s in Kyiv', (approvedAt, nextOn) => {
    expect(nextVacancyChangeOn(new Date(approvedAt))).toBe(nextOn);
  });

  it('has no limit before the first approved change', () => {
    expect(nextVacancyChangeOn(null)).toBeNull();
  });
});

describe('changeRefusal [BONUS-16, 17, 18, ADR-032 §7]', () => {
  it.each(['DRAFT', 'OPEN', 'ON_HOLD'] as const)(
    'allows a %s vacancy',
    (status: VacancyStatus) => {
      expect(codeOf(vacancy({ status }), change(vacancyNow))).toBeNull();
    },
  );

  it.each<[string, Partial<VacancyFacts>]>([
    ['filled', { status: 'FILLED' }],
    ['cancelled', { status: 'CANCELLED' }],
    ['deleted', { deleted: true }],
  ])('refuses a %s vacancy', (_case, patch) => {
    expect(codeOf(vacancy(patch), change(vacancyNow))).toBe('VACANCY_NOT_OPEN');
  });

  it('refuses a second open request only', () => {
    for (const facts of [
      vacancy({ pendingRequest: true }),
      position({ pendingRequest: true }),
    ]) {
      const expected = facts.current;
      expect(codeOf(facts, change(expected, { intent: 'REQUEST' }))).toBe(
        'BONUS_REQUEST_PENDING',
      );
      expect(codeOf(facts, change(expected))).toBeNull();
      expect(codeOf(facts, change(expected, { intent: 'APPROVE' }))).toBeNull();
    }
  });

  it.each<[string, Partial<BonusSnapshot>]>([
    ['override', { override: true }],
    ['amount', { amountMinor: 200000n }],
    ['scheme', { scheme: 'SPLIT_30_70' }],
  ])('refuses a change made against another %s', (_field, patch) => {
    const stale = { ...positionNow, ...patch };
    expect(codeOf(position(), change(stale))).toBe('STALE_STATE');
    expect(codeOf(position(), change(stale, { intent: 'REQUEST' }))).toBe(
      'STALE_STATE',
    );
    expect(codeOf(position(), change(stale, { intent: 'APPROVE' }))).toBe(
      'BONUS_REQUEST_STALE',
    );
  });

  const bare: BonusSnapshot = {
    override: false,
    amountMinor: null,
    scheme: null,
  };

  it.each<[string, Partial<ProposedChange>, string | null]>([
    ['direct set without a scheme', {}, 'SCHEME_REQUIRED'],
    ['approval without a scheme', { intent: 'APPROVE' }, 'SCHEME_REQUIRED'],
    ['direct set with a scheme', { scheme: 'FULL' }, null],
    ['approval with a scheme', { intent: 'APPROVE', scheme: 'FULL' }, null],
    ['request, the Admin picks later', { intent: 'REQUEST' }, null],
    ['removal', { mode: 'REMOVE' }, null],
  ])('position without a scheme: %s', (_case, patch, expected) => {
    expect(codeOf(position({ current: bare }), change(bare, patch))).toBe(
      expected,
    );
  });

  it('keeps the stored scheme of a position', () => {
    expect(codeOf(position(), change(positionNow))).toBeNull();
  });

  it.each<[ProposedChange['mode'], string | null]>([
    ['SET', 'POSITION_SCHEME_MISSING'],
    ['REMOVE', 'POSITION_SCHEME_MISSING'],
    ['INHERIT', null],
  ])('vacancy of a position without a scheme: %s', (mode, expected) => {
    expect(
      codeOf(vacancy({ positionScheme: null }), change(vacancyNow, { mode })),
    ).toBe(expected);
  });

  it.each(['DIRECT', 'REQUEST', 'APPROVE'] as const)(
    'holds a %s until two months after the last approved change',
    (intent) => {
      const facts = vacancy({
        lastApprovedAt: new Date('2026-12-29T10:00:00Z'),
      });
      const proposed = change(vacancyNow, { intent });
      expect(
        changeRefusal(
          facts,
          proposed,
          fixedClock(new Date('2027-02-27T21:59:59Z')),
        ),
      ).toEqual({
        code: 'BONUS_CHANGE_TOO_SOON',
        nextChangeOn: '2027-02-28',
      });
      expect(
        changeRefusal(
          facts,
          proposed,
          fixedClock(new Date('2027-02-27T22:00:00Z')),
        ),
      ).toBeNull();
    },
  );

  it('does not limit positions in time', () => {
    expect(codeOf(position(), change(positionNow))).toBeNull();
  });
});
