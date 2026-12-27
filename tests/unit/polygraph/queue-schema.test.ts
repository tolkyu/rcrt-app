import { describe, expect, it } from 'vitest';
import { polygraphQueueQuerySchema } from '../../../lib/schemas/polygraph-queue';

const ID = '5d1d1b7a-1f47-4b8c-9d3f-0a4f0f2c1111';
const AT = '2027-01-14T09:00:00.000000Z';

describe('polygraph queue cursor [UI-01]', () => {
  it.each([
    [`0_infinity_${AT}_${ID}`, true],
    [`1_${AT}_${AT}_${ID}`, true],
    [`2_${AT}_${AT}_${ID}`, false],
    [`0_2027-13-40T09:00:00.000000Z_${AT}_${ID}`, false],
    [`0_infinity_${AT}_x`, false],
    ['x', false],
    [`0_2026-02-30T09:00:00.000000Z_${AT}_${ID}`, false],
    [`0_infinity_2026-02-30T09:00:00.000000Z_${ID}`, false],
    [`0_0000-01-14T09:00:00.000000Z_${AT}_${ID}`, false],
    [`0_infinity_0000-01-14T09:00:00.000000Z_${ID}`, false],
    [`0_infinity_infinity_${ID}`, false],
    [`0_infinity_${AT}_${ID}_x`, false],
  ])('%s', (cursor, valid) => {
    expect(polygraphQueueQuerySchema.safeParse({ cursor }).success).toBe(valid);
  });
});
