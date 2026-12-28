import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { CloneSuggestionPage } from '@/lib/schemas/clone-suggestion';
import { retryServerErrors } from './vacancy-detail';

const firstPage = (): string | null => null;

export const cloneSuggestionsQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.cloneSuggestions(id),
    initialPageParam: firstPage(),
    retry: retryServerErrors,
    getNextPageParam: (page: CloneSuggestionPage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<CloneSuggestionPage> =>
      apiRequest(
        `/vacancies/${encodeURIComponent(id)}/clone-suggestions${
          pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''
        }`,
        {
          schema: async () =>
            (await import('@/lib/schemas/clone-suggestion'))
              .cloneSuggestionPageSchema,
          signal,
          background: true,
        },
      ),
  });
