import {
  infiniteQueryOptions,
  queryOptions,
  type InfiniteData,
} from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import type { HistoryFilter } from '@/lib/candidate-history';
import { outdatedCards } from '@/lib/card-outdated';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateHistoryPage } from '@/lib/schemas/candidate-card';
import { retryServerErrors } from './vacancy-detail';

export const requestCandidateCard = (id: string, signal?: AbortSignal) =>
  apiRequest(`/candidates/${encodeURIComponent(id)}`, {
    schema: async () =>
      (await import('@/lib/schemas/candidate-card')).candidateCardSchema,
    ...(signal ? { signal } : {}),
    background: true,
  });

export const candidateCardQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.candidate(id),
    retry: retryServerErrors,
    queryFn: async ({ signal }) => {
      const card = await requestCandidateCard(id, signal);
      if (!signal.aborted) outdatedCards.delete(id);
      return card;
    },
  });

export const candidateHistoryQuery = (id: string, filter: HistoryFilter) =>
  infiniteQueryOptions<
    CandidateHistoryPage,
    Error,
    InfiniteData<CandidateHistoryPage, string | null>,
    ReturnType<typeof queryKeys.candidateHistory>,
    string | null
  >({
    queryKey: queryKeys.candidateHistory(id, filter),
    initialPageParam: null,
    retry: retryServerErrors,
    getNextPageParam: (page) => page.nextCursor,
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams({ filter });
      if (pageParam !== null) search.set('cursor', pageParam);
      return apiRequest(
        `/candidates/${encodeURIComponent(id)}/history?${search}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/candidate-card'))
              .candidateHistoryPageSchema,
          signal,
          background: true,
        },
      );
    },
  });
