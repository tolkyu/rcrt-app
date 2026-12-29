import { describe, expect, it } from 'vitest';
import { resolveVacancyBonus, splitBonus } from '@/server/domain/bonus/terms';
import type { BonusScheme } from '@/server/domain/bonus/types';

describe('resolveVacancyBonus [BONUS-01, 16, ADR-032 §4.1]', () => {
  it.each<
    [string, bigint | null, BonusScheme | null, boolean, bigint | null, unknown]
  >([
    ['position amount', 100000n, 'FULL', false, null, [100000n, 'FULL']],
    ['vacancy amount wins', 100000n, 'FULL', true, 150000n, [150000n, 'FULL']],
    ['vacancy without bonus', 100000n, 'FULL', true, null, null],
    [
      'override survives a removed position amount',
      null,
      'SPLIT_30_70',
      true,
      150000n,
      [150000n, 'SPLIT_30_70'],
    ],
    ['inherits no amount', null, 'FULL', false, null, null],
    ['inherit ignores a stale value', null, 'FULL', false, 150000n, null],
    ['no scheme', 100000n, null, false, null, null],
    ['override without a scheme', null, null, true, 150000n, null],
  ])('%s', (_case, amount, scheme, override, own, expected) => {
    const terms = resolveVacancyBonus(
      { amountMinor: amount, scheme },
      { override, amountMinor: own },
    );
    expect(terms && [terms.amountMinor, terms.scheme]).toEqual(expected);
  });
});

describe('splitBonus [BONUS-18, D303]', () => {
  it.each<[bigint, bigint, bigint]>([
    [100000n, 30000n, 70000n],
    [100100n, 30030n, 70070n],
    [100n, 30n, 70n],
    [101n, 30n, 71n],
    [100000000n, 30000000n, 70000000n],
  ])('30/70 of %s is %s and %s', (amountMinor, first, rest) => {
    expect(splitBonus({ amountMinor, scheme: 'SPLIT_30_70' })).toEqual([
      { kind: 'DAY_30', amountMinor: first },
      { kind: 'PASS', amountMinor: rest },
    ]);
    expect(first + rest).toBe(amountMinor);
  });

  it('pays the full amount on the pass', () => {
    expect(splitBonus({ amountMinor: 100100n, scheme: 'FULL' })).toEqual([
      { kind: 'PASS', amountMinor: 100100n },
    ]);
  });
});
