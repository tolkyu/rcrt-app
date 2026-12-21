import { describe, expect, it } from 'vitest';
import { kyivDate } from '../../../lib/kyiv-date';
import { addWorkingDays } from '../../../server/domain/pipeline/working-days';

describe('working days [PIPE-09]', () => {
  it.each([
    ['2026-12-18', 2, '2026-12-22'],
    ['2026-12-18', 4, '2026-12-24'],
    ['2026-12-18', 0, '2026-12-18'],
    ['2026-12-19', 1, '2026-12-21'],
    ['2026-12-20', 1, '2026-12-21'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-03-26', 1, '2027-03-29'],
    ['2027-10-29', 1, '2027-11-01'],
  ])(
    '%s + %d working days -> %s with no holiday calendar',
    (from, count, expected) => {
      expect(addWorkingDays(from, count)).toBe(expected);
    },
  );
  it.each([
    ['2026-12-17T21:59:59.999Z', '2026-12-21'],
    ['2026-12-17T22:00:00.000Z', '2026-12-22'],
    ['2026-12-18T21:59:59.999Z', '2026-12-22'],
    ['2026-12-18T22:00:00.000Z', '2026-12-22'],
  ])('submission at the Kyiv midnight tie %s', (at, expected) => {
    expect(addWorkingDays(kyivDate(new Date(at)), 2)).toBe(expected);
  });
  it.each([-1, 0.5, NaN, Infinity])(
    'rejects invalid working-day count %s',
    (count) => {
      expect(() => addWorkingDays('2026-12-18', count)).toThrow(
        'INVALID_WORKING_DAYS',
      );
    },
  );
  it.each(['2026-02-30', '2026-13-01', 'invalid'])(
    'rejects invalid Kyiv date %s',
    (date) => {
      expect(() => addWorkingDays(date, 1)).toThrow('INVALID_KYIV_DATE');
    },
  );
});
