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
