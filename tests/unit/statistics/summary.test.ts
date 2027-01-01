import { describe, expect, it } from 'vitest';
import {
  countChange,
  formatCountChange,
  formatStatisticsDay,
} from '@/lib/statistics-format';
import { statisticsParams, statisticsSearch } from '@/lib/statistics-filters';
import {
  statisticsQuerySchema,
  statisticsSummarySchema,
} from '@/lib/schemas/statistics';
import { statisticsSummaryQuery } from '@/lib/queries/statistics';
import { queryKeys } from '@/lib/query-keys';

describe('statistics summary formatting and URL contract [STAT-09]', () => {
  it.each([
    [12, 10, 20],
    [10, 12, -16.7],
    [10, 10, 0],
    [0, 0, null],
    [10, 0, null],
    [0, 10, -100],
    [1, null, null],
    [3, 8, -62.5],
    [1001, 1000, 0.1],
  ] as const)('compares %s with %s', (value, previous, expected) => {
    expect(countChange(value, previous)).toBe(expected);
  });
  it.each([
    [20, '+20 %'],
    [-16.7, '−16,7 %'],
    [0, '0'],
  ] as const)('formats %s', (value, expected) =>
    expect(formatCountChange(value)).toBe(expected),
  );
  it('formats echoed days without local timezone conversion', () =>
    expect(formatStatisticsDay('2027-01-01')).toBe('01.01.2027'));
  it('shares only filter ids in canonical order and keeps duplicate inputs invalid', () => {
    const input = statisticsQuerySchema.parse({
      to: '2026-12-19',
      period: 'CUSTOM',
      from: '2026-12-10',
    });
    const search = statisticsSearch(input);
    expect(search).toBe('period=CUSTOM&from=2026-12-10&to=2026-12-19');
    expect(
      statisticsQuerySchema.parse(
        statisticsParams(new URLSearchParams(search)),
      ),
    ).toEqual(input);
    expect(
      statisticsQuerySchema.safeParse(
        statisticsParams(new URLSearchParams('period=YEAR&period=QUARTER')),
      ).success,
    ).toBe(false);
    expect(
      statisticsParams(new URLSearchParams('name=private&period=YEAR')),
    ).toEqual({ period: 'YEAR' });
    expect(statisticsSummaryQuery(input).queryKey).toEqual(
      queryKeys.statistics('summary', input),
    );
  });
  it('requires echoed comparison periods and nonnegative integer counts', () => {
    const response = {
      period: {
        from: '2026-12-01',
        to: '2026-12-29',
        previousFrom: '2026-11-01',
        previousTo: '2026-11-29',
      },
      added: { value: 12, previous: 10 },
      hired: { value: 0, previous: null },
      passed: { value: 1, previous: 0 },
    };
    expect(statisticsSummarySchema.parse(response)).toEqual(response);
    expect(
      statisticsSummarySchema.safeParse({
        ...response,
        added: { value: -1, previous: 0 },
      }).success,
    ).toBe(false);
    expect(
      statisticsSummarySchema.safeParse({
        ...response,
        hired: { value: 1.5, previous: 0 },
      }).success,
    ).toBe(false);
    expect(
      statisticsSummarySchema.safeParse({
        ...response,
        period: { from: '2026-12-01', to: '2026-12-29' },
      }).success,
    ).toBe(false);
  });
});
