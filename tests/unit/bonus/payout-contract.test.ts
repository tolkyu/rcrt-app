import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  markBonusPaidSchema,
  undoBonusPaidSchema,
} from '@/lib/schemas/bonus-payout';
import { payoutMonthAllowed } from '@/server/domain/bonus/payout';
import { fixedClock } from '@/server/domain/clock';

const id = randomUUID();
describe('payout contract [BONUS-13]', () => {
  it.each([
    { partIds: [] },
    { partIds: Array.from({ length: 201 }, () => randomUUID()) },
    { partIds: [id, id] },
    { partIds: ['bad'] },
  ])('refuses invalid part selections', ({ partIds }) => {
    expect(markBonusPaidSchema.safeParse({ partIds }).success).toBe(false);
  });
  it('accepts 200 unique parts and canonicalizes their order', () => {
    const partIds = Array.from({ length: 200 }, () => randomUUID());
    expect(markBonusPaidSchema.parse({ partIds }).partIds).toEqual(
      [...partIds].sort(),
    );
  });
  it.each(['2026-00', '2026-13', '0000-01', '2026-1', '2026-12-01'])(
    'refuses malformed month %s',
    (payoutMonth) => {
      expect(
        markBonusPaidSchema.safeParse({ partIds: [id], payoutMonth }).success,
      ).toBe(false);
    },
  );
  it.each(['', '   ', '\n\t', 'x'.repeat(501), 'abc\u0000'])(
    'requires a nonempty valid reason',
    (reason) => {
      expect(
        undoBonusPaidSchema.safeParse({ partIds: [id], reason }).success,
      ).toBe(false);
    },
  );
  it('normalizes a multiline reason', () => {
    expect(
      undoBonusPaidSchema.parse({
        partIds: [id],
        reason: '  Помилка\nобліку  ',
      }).reason,
    ).toBe('Помилка\nобліку');
  });
  it('uses next Kyiv month across year boundaries and February', () => {
    const clock = fixedClock(new Date('2026-12-31T22:30:00Z'));
    expect(payoutMonthAllowed('2027-02', '2026-12-31', clock)).toBe(true);
    expect(payoutMonthAllowed('2027-03', '2026-12-31', clock)).toBe(false);
    expect(payoutMonthAllowed('2026-11', '2026-12-01', clock)).toBe(false);
  });
});
