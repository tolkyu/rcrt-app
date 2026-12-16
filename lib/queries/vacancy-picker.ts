import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { candidateSearchKey } from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyPage } from '@/lib/schemas/vacancy';
import { retryServerErrors } from './vacancy-detail';

const firstPage = (): string | null => null;

export const vacancyPickerQuery = (verticalId: string, q: string | null) =>
  infiniteQueryOptions({
    queryKey: queryKeys.vacancyPicker(
      verticalId,
      q === null ? 'all' : candidateSearchKey(q),
    ),
    initialPageParam: firstPage(),
    retry: retryServerErrors,
    getNextPageParam: (page: VacancyPage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<VacancyPage> => {
      const search = new URLSearchParams({
        vertical: verticalId,
        status: 'OPEN',
        addable: 'true',
      });
      if (q !== null) search.set('q', q);
      if (pageParam) search.set('cursor', pageParam);
      return apiRequest(`/vacancies?${search}`, {
        schema: async () =>
          (await import('@/lib/schemas/vacancy')).vacancyPageSchema,
        signal,
        background: true,
      });
    },
  });
