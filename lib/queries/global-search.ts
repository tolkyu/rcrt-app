import { queryOptions } from '@tanstack/react-query';
import { apiRequest, ApiError } from '@/lib/api-client';
import { candidateSearchKey } from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';

export const globalSearchQuery = (q: string) =>
  queryOptions({
    queryKey: queryKeys.globalSearch(candidateSearchKey(q)),
    gcTime: 0,
    staleTime: 0,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 1,
    queryFn: ({ signal }) =>
      apiRequest('/search', {
        method: 'POST',
        body: { q },
        schema: async () =>
          (await import('@/lib/schemas/global-search'))
            .globalSearchResultSchema,
        signal,
        background: true,
      }),
  });
