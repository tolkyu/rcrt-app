import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyHistoryPage } from '@/lib/schemas/vacancy-history-page';
import { retryServerErrors } from './vacancy-detail';

const firstPage = (): string | null => null;

export const vacancyHistoryQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.vacancyHistory(id),
    initialPageParam: firstPage(),
    retry: retryServerErrors,
    getNextPageParam: (page: VacancyHistoryPage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<VacancyHistoryPage> => {
      const search = pageParam
        ? `?${new URLSearchParams({ cursor: pageParam })}`
        : '';
      return apiRequest(
        `/vacancies/${encodeURIComponent(id)}/history${search}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/vacancy-history-page'))
              .vacancyHistoryPageSchema,
          signal,
          background: true,
        },
      );
    },
  });
