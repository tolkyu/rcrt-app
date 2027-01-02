import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiRequest } from '../api-client';
import { queryKeys } from '../query-keys';
import { statisticsSearch } from '../statistics-filters';
import type { StatisticsQuery } from '../schemas/statistics';
import { retryServerErrors } from './vacancy-detail';

export const statisticsOptionsQuery = () =>
  queryOptions({
    queryKey: queryKeys.statistics('options', {}),
    staleTime: 60_000,
    refetchOnMount: 'always',
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/statistics/options', {
        signal,
        background: true,
        schema: async () =>
          (await import('../schemas/statistics')).statisticsOptionsSchema,
      }),
  });
export const statisticsSummaryQuery = (filters: StatisticsQuery) =>
  queryOptions({
    queryKey: queryKeys.statistics('summary', filters),
    staleTime: 60_000,
    refetchOnMount: 'always',
    retry: retryServerErrors,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest(`/statistics/overview/summary?${statisticsSearch(filters)}`, {
        signal,
        background: true,
        schema: async () =>
          (await import('../schemas/statistics')).statisticsSummarySchema,
      }),
  });

export const statisticsFunnelQuery = (filters: StatisticsQuery) =>
  queryOptions({
    queryKey: queryKeys.statistics('funnel', filters),
    staleTime: 60_000,
    refetchOnMount: 'always',
    retry: retryServerErrors,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest(`/statistics/overview/funnel?${statisticsSearch(filters)}`, {
        signal,
        background: true,
        schema: async () =>
          (await import('../schemas/statistics')).statisticsFunnelSchema,
      }),
  });
