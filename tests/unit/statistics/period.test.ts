import { describe, expect, it } from 'vitest';
import { kyivDate } from '@/lib/kyiv-date';
import { statisticsQuerySchema } from '@/lib/schemas/statistics';
import { resolvePeriod } from '@/server/domain/statistics/period';
import { kyivDateBounds } from '@/server/audit/period';

describe('statistics Kyiv calendar periods [STAT-09, ADR-033]', () => {
  it.each([
    ['CURRENT_MONTH', '2026-12-01', '2026-12-29', '2026-11-01', '2026-11-29'],
    ['LAST_MONTH', '2026-11-01', '2026-11-30', '2026-10-01', '2026-10-30'],
    ['QUARTER', '2026-10-01', '2026-12-29', '2026-07-01', '2026-09-28'],
    ['YEAR', '2026-01-01', '2026-12-29', '2025-01-01', '2025-12-29'],
  ] as const)(
    '%s matches the approved example',
    (period, from, to, previousFrom, previousTo) => {
      expect(resolvePeriod({ period }, '2026-12-29')).toEqual({
        from,
        to,
        previousFrom,
        previousTo,
      });
    },
  );

  it.each([
    ['CURRENT_MONTH', '2027-03-31', '2027-02-01', '2027-02-28'],
    ['CURRENT_MONTH', '2028-03-31', '2028-02-01', '2028-02-29'],
    ['QUARTER', '2026-03-31', '2025-10-01', '2025-12-29'],
    ['YEAR', '2028-12-31', '2027-01-01', '2027-12-31'],
    ['LAST_MONTH', '2027-04-15', '2027-02-01', '2027-02-28'],
  ] as const)(
    '%s clamps comparison at %s',
    (period, today, previousFrom, previousTo) => {
      expect(resolvePeriod({ period }, today)).toMatchObject({
        previousFrom,
        previousTo,
      });
    },
  );

  it('compares custom inclusive dates with the preceding N days', () => {
    expect(
      resolvePeriod(
        { period: 'CUSTOM', from: '2026-12-10', to: '2026-12-19' },
        '2026-12-29',
      ),
    ).toEqual({
      from: '2026-12-10',
      to: '2026-12-19',
      previousFrom: '2026-11-30',
      previousTo: '2026-12-09',
    });
    expect(
      resolvePeriod(
        { period: 'CUSTOM', from: '2026-12-29', to: '2026-12-29' },
        '2026-12-29',
      ),
    ).toMatchObject({ previousFrom: '2026-12-28', previousTo: '2026-12-28' });
  });

  it('accepts the inclusive 366-day limit and the 2020 boundary', () => {
    expect(
      resolvePeriod(
        { period: 'CUSTOM', from: '2024-01-01', to: '2024-12-31' },
        '2026-12-29',
      ).previousFrom,
    ).toBe('2022-12-31');
    expect(
      resolvePeriod(
        { period: 'CUSTOM', from: '2020-01-01', to: '2020-01-01' },
        '2026-12-29',
      ).previousTo,
    ).toBe('2019-12-31');
  });

  it.each([
    [{ period: 'CUSTOM' }, 'query.from', 'required'],
    [{ period: 'CUSTOM', from: '2026-12-01' }, 'query.to', 'required'],
    [
      { period: 'CUSTOM', from: '2026-12-02', to: '2026-12-01' },
      'query.from',
      'after_end',
    ],
    [
      { period: 'CUSTOM', from: '2026-12-01', to: '2026-12-30' },
      'query.to',
      'in_future',
    ],
    [
      { period: 'CUSTOM', from: '2024-01-01', to: '2025-01-01' },
      'query.to',
      'too_long',
    ],
    [
      { period: 'CUSTOM', from: '2019-12-31', to: '2020-01-01' },
      'query.from',
      'too_early',
    ],
    [{ period: 'YEAR', from: '2026-01-01' }, 'query.from', 'custom_only'],
  ] as const)('refuses %j', (input, path, code) => {
    expect(() => resolvePeriod(input, '2026-12-29')).toThrowError(
      expect.objectContaining({
        status: 400,
        errors: expect.arrayContaining([{ path, code }]),
      }),
    );
  });

  it.each(['2026-02-29', '2026-13-01', '0000-01-01', '2026-1-01'])(
    'refuses malformed dates %s',
    (from) => {
      expect(
        statisticsQuerySchema.safeParse({
          period: 'CUSTOM',
          from,
          to: '2026-12-29',
        }).success,
      ).toBe(false);
    },
  );

  it('defaults to current month and refuses unknown/repeated input shapes', () => {
    expect(statisticsQuerySchema.parse({})).toEqual({
      period: 'CURRENT_MONTH',
    });
    expect(
      statisticsQuerySchema.safeParse({ period: ['YEAR', 'QUARTER'] }).success,
    ).toBe(false);
    expect(
      statisticsQuerySchema.safeParse({ candidateName: 'name' }).success,
    ).toBe(false);
  });

  it.each([
    ['2026-10-25', 25],
    ['2027-03-28', 23],
  ] as const)('keeps %s a single Kyiv day (%s hours)', (day, hours) => {
    const bounds = kyivDateBounds(day, day);
    expect((bounds.to!.getTime() - bounds.from!.getTime()) / 3_600_000).toBe(
      hours,
    );
    expect(
      resolvePeriod({ period: 'CUSTOM', from: day, to: day }, '2027-12-31'),
    ).toMatchObject({ from: day, to: day });
  });

  it('rolls year at Kyiv midnight', () => {
    expect(
      resolvePeriod(
        { period: 'YEAR' },
        kyivDate(new Date('2026-12-31T22:30:00Z')),
      ),
    ).toEqual({
      from: '2027-01-01',
      to: '2027-01-01',
      previousFrom: '2026-01-01',
      previousTo: '2026-01-01',
    });
  });
});
