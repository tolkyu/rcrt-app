import { describe, expect, it } from 'vitest';
import { createBonusChangeSchema } from '@/lib/schemas/bonus';
import {
  createPositionSchema,
  patchPositionSchema,
  positionSchema,
} from '@/lib/schemas/position';

const ID = '00000000-0000-4000-8000-000000000001';
const set = {
  target: { type: 'POSITION', id: ID },
  mode: 'SET',
  amountMinor: '100000',
  scheme: 'SPLIT_30_70',
  reason: 'Нова сума',
  expected: { override: false, amountMinor: null, scheme: null },
};
const issues = (input: unknown) =>
  createBonusChangeSchema
    .safeParse(input)
    .error?.issues.map((issue) => issue.path.join('.'));

describe('bonus change contract [BONUS-01, BONUS-18]', () => {
  it.each(['100', '100000', '100000000'])('accepts %s', (amountMinor) => {
    expect(issues({ ...set, amountMinor })).toBeUndefined();
  });

  it.each(['0', '-500', '1050', '10.5', 'сто', '', '100000100', 100000])(
    'refuses the amount %o',
    (amountMinor) => {
      expect(issues({ ...set, amountMinor })).toEqual(['amountMinor']);
    },
  );

  it.each(['', '   ', ' \n\t ', 'а'.repeat(501), 'до\u0000'])(
    'refuses the reason %o',
    (reason) => {
      expect(issues({ ...set, reason })).toContain('reason');
    },
  );

  it('trims the reason', () => {
    expect(
      createBonusChangeSchema.parse({ ...set, reason: '  Нова сума  ' }).reason,
    ).toBe('Нова сума');
  });

  it.each([
    { ...set, mode: 'REMOVE' },
    { ...set, mode: 'INHERIT' },
    { ...set, target: { type: 'VACANCY', id: ID } },
    { ...set, expected: { ...set.expected, override: true } },
    { ...set, extra: 1 },
  ])('refuses the shape %#', (input) => {
    expect(createBonusChangeSchema.safeParse(input).success).toBe(false);
  });
});

describe('vacancy bonus change contract [BONUS-16]', () => {
  const shared = {
    target: { type: 'VACANCY', id: ID },
    reason: 'Нова сума',
    expected: { override: true, amountMinor: '100000', scheme: null },
  };

  it.each([
    { ...shared, mode: 'SET', amountMinor: '150000' },
    { ...shared, mode: 'REMOVE' },
    { ...shared, mode: 'INHERIT' },
  ])('accepts $mode', (input) => {
    expect(issues(input)).toBeUndefined();
  });

  it.each([
    [
      'a scheme',
      { ...shared, mode: 'SET', amountMinor: '150000', scheme: 'FULL' },
      'scheme',
    ],
    [
      'an expected scheme',
      {
        ...shared,
        mode: 'REMOVE',
        expected: { ...shared.expected, scheme: 'FULL' },
      },
      'expected.scheme',
    ],
  ])('refuses %s', (_name, input, path) => {
    expect(issues(input)).toEqual([path]);
  });
});

describe('position payloads carry no bonus [BONUS-20]', () => {
  it.each([
    { bonusAmountMinor: '100000' },
    { bonusScheme: 'FULL' },
    { amountMinor: '100000' },
    { scheme: 'FULL' },
  ])('create and patch refuse %o', (extra) => {
    expect(
      createPositionSchema.safeParse({
        verticalId: ID,
        name: 'Посада',
        ...extra,
      }).success,
    ).toBe(false);
    expect(
      patchPositionSchema.safeParse({
        expectedVersion: 1,
        name: 'Посада',
        ...extra,
      }).success,
    ).toBe(false);
  });

  it('has no bonus field in the position answer', () => {
    expect(
      Object.keys(positionSchema.shape).filter((key) =>
        /bonus|amount|scheme/i.test(key),
      ),
    ).toEqual([]);
  });
});
