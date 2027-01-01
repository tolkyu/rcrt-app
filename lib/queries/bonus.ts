import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import type { BonusChangeList } from '@/lib/schemas/bonus';

export const bonusPositionsQuery = () =>
  queryOptions({
    queryKey: queryKeys.bonusPositions(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/bonus/positions', {
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusPositionListSchema,
        signal,
        background: true,
      }),
  });

export const bonusLaunchQuery = () =>
  queryOptions({
    queryKey: queryKeys.bonusLaunch(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/bonus/launch', {
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusLaunchSchema,
        signal,
        background: true,
      }),
  });

export const vacancyBonusQuery = (id: string, positionId: string | null) =>
  queryOptions({
    queryKey: queryKeys.vacancyBonus(id, positionId),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/vacancies/${encodeURIComponent(id)}/bonus`, {
        schema: async () =>
          (await import('@/lib/schemas/bonus')).vacancyBonusSchema,
        signal,
        background: true,
      }),
  });

export type BonusRequestMode = 'decide' | 'request';

export const bonusRequestsQuery = (mode: BonusRequestMode) =>
  infiniteQueryOptions({
    queryKey: queryKeys.bonusRequests(mode),
    retry: retryServerErrors,
    initialPageParam: null as string | null,
    getNextPageParam: (last: BonusChangeList) => last.nextCursor,
    queryFn: async ({ pageParam, signal }): Promise<BonusChangeList> => {
      const params = new URLSearchParams(
        mode === 'decide' ? { status: 'PENDING' } : { requestsOnly: 'true' },
      );
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest(`/bonus/changes?${params.toString()}`, {
        schema: async () =>
          (await import('@/lib/schemas/bonus')).bonusChangeListSchema,
        signal,
        background: true,
      });
    },
  });
