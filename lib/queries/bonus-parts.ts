import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import type { BonusPartFilters } from '@/lib/bonus-part-filters';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import type { BonusPartList } from '@/lib/schemas/bonus-parts';

export const bonusPartsQuery = (filters: BonusPartFilters) =>
  infiniteQueryOptions({
    queryKey: queryKeys.bonusParts(filters),
    retry: retryServerErrors,
    initialPageParam: null as string | null,
    getNextPageParam: (last: BonusPartList) => last.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<BonusPartList> => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters))
        if (value) params.set(key, value);
      if (pageParam) params.set('cursor', pageParam);
      return apiRequest(`/bonus/parts?${params}`, {
        signal,
        background: true,
        schema: async () =>
          (await import('@/lib/schemas/bonus-parts')).bonusPartListSchema,
      });
    },
  });
export const bonusPartOptionsQuery = () =>
  queryOptions({
    queryKey: queryKeys.bonusPartOptions(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/bonus/parts/options', {
        signal,
        background: true,
        schema: async () =>
          (await import('@/lib/schemas/bonus-parts')).bonusPartOptionsSchema,
      }),
  });
