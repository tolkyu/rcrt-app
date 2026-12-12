import { queryOptions } from '@tanstack/react-query';
import { apiRequest, ApiError } from '@/lib/api-client';
import { candidateSearchKey } from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';

export interface SearchGeneration {
  readonly id: number;
  readonly isCurrent: () => boolean;
}

export const globalSearchQuery = (
  q: string,
  generation: SearchGeneration,
  lifetime: number,
) =>
  queryOptions({
    queryKey: [
      ...queryKeys.globalSearch(candidateSearchKey(q)),
      generation.id,
      lifetime,
    ],
    gcTime: 0,
    staleTime: 0,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 1,
    queryFn: async ({ signal }) => {
      const current = () => {
        if (signal.aborted || !generation.isCurrent())
          throw new DOMException('Search closed', 'AbortError');
      };
      current();
      const result = await apiRequest('/search', {
        method: 'POST',
        body: { q },
        schema: async () =>
          (await import('@/lib/schemas/global-search'))
            .globalSearchResultSchema,
        signal,
        background: true,
      });
      current();
      return result;
    },
  });
