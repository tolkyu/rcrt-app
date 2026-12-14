import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type {
  VacancyApplicationPage,
  VacancyApplicationState,
} from '@/lib/schemas/vacancy-application';
import { retryServerErrors } from './vacancy-detail';

export const vacancyStageCountsQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.vacancyStageCounts(id),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/vacancies/${encodeURIComponent(id)}/stage-counts`, {
        schema: async () =>
          (await import('@/lib/schemas/vacancy-application'))
            .vacancyStageCountsSchema,
        signal,
        background: true,
      }),
  });

const firstPage = (): string | null => null;

export const vacancyApplicationsQuery = (
  id: string,
  state: VacancyApplicationState,
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.vacancyApplications(id, state),
    initialPageParam: firstPage(),
    retry: retryServerErrors,
    getNextPageParam: (page: VacancyApplicationPage) => page.nextCursor,
    queryFn: ({ pageParam, signal }): Promise<VacancyApplicationPage> => {
      const search = new URLSearchParams({ state });
      if (pageParam) search.set('cursor', pageParam);
      return apiRequest(
        `/vacancies/${encodeURIComponent(id)}/applications?${search}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/vacancy-application'))
              .vacancyApplicationPageSchema,
          signal,
          background: true,
        },
      );
    },
  });
