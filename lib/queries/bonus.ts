import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';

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
