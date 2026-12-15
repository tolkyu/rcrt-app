import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { candidateSearchKey } from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyPoolPage } from '@/lib/schemas/vacancy-pool';
import { retryServerErrors } from './vacancy-detail';

const firstPage = (): string | null => null;

export const vacancyPoolQuery = (id: string, q: string | null) =>
  infiniteQueryOptions({
    queryKey: queryKeys.vacancyPool(
      id,
      q === null ? 'all' : candidateSearchKey(q),
    ),
    initialPageParam: firstPage(),
    retry: retryServerErrors,
    getNextPageParam: (page: VacancyPoolPage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<VacancyPoolPage> =>
      apiRequest(`/vacancies/${encodeURIComponent(id)}/pool-candidates`, {
        method: 'POST',
        body: {
          ...(q === null ? {} : { q }),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        schema: async () =>
          (await import('@/lib/schemas/vacancy-pool')).vacancyPoolPageSchema,
        signal,
        background: true,
      }),
  });
