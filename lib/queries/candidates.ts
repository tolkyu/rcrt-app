import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import {
  candidateListQuery,
  type CandidateListFilters,
} from '@/lib/candidate-filters';
import { candidateSearchKey } from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';
import type { CandidatePage } from '@/lib/schemas/candidate';
import { retryServerErrors } from './vacancy-detail';

/** First page param is `null` (JSON-safe), so a server-seeded page hydrates as page one. */
export const candidatesQuery = (filters: CandidateListFilters, q?: string) =>
  infiniteQueryOptions({
    queryKey: q
      ? queryKeys.candidateSearch(filters, candidateSearchKey(q))
      : queryKeys.candidates(filters),
    initialPageParam: null as string | null,
    retry: retryServerErrors,
    getNextPageParam: (page: CandidatePage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<CandidatePage> =>
      q
        ? apiRequest('/candidates/search', {
            method: 'POST',
            body: { q, filters, ...(pageParam ? { cursor: pageParam } : {}) },
            schema: async () =>
              (await import('@/lib/schemas/candidate')).candidatePageSchema,
            signal,
            background: true,
          })
        : apiRequest(`/candidates?${candidateListQuery(filters, pageParam)}`, {
            schema: async () =>
              (await import('@/lib/schemas/candidate')).candidatePageSchema,
            signal,
            background: true,
          }),
  });

export const candidateFilterOptionsQuery = () =>
  queryOptions({
    queryKey: queryKeys.candidateFilterOptions(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/candidates/filter-options', {
        schema: async () =>
          (await import('@/lib/schemas/candidate'))
            .candidateFilterOptionsSchema,
        signal,
        background: true,
      }),
  });
