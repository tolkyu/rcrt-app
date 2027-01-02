import { ACTIVE_APPLICATION_STAGES } from './candidate-options';

export const STATISTICS_FUNNEL_STAGES = [
  ...ACTIVE_APPLICATION_STAGES,
  'PROBATION_PASSED',
] as const;

import type { StatisticsQuery } from './schemas/statistics';

export const STATISTICS_PERIODS = [
  'CURRENT_MONTH',
  'LAST_MONTH',
  'QUARTER',
  'YEAR',
  'CUSTOM',
] as const;

export const STATISTICS_FILTER_KEYS = [
  'period',
  'from',
  'to',
  'verticalId',
  'positionId',
  'recruiterId',
  'teamLeadId',
] as const;

export function statisticsParams(params: {
  getAll: (key: string) => string[];
}): Record<string, string | string[]> {
  return Object.fromEntries(
    STATISTICS_FILTER_KEYS.flatMap((key) => {
      const values = params.getAll(key);
      return values.length
        ? [[key, values.length === 1 ? values[0]! : values]]
        : [];
    }),
  );
}

export function statisticsSearch(input: StatisticsQuery): string {
  const params = new URLSearchParams();
  for (const key of STATISTICS_FILTER_KEYS)
    if (input[key]) params.set(key, input[key]);
  return params.toString();
}
