import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';

export const vacancyRoutingGroupQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.vacancyRoutingGroup(id),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/vacancies/${encodeURIComponent(id)}/routing-group`, {
        schema: async () =>
          (await import('@/lib/schemas/routing-group')).routingGroupSchema,
        signal,
        background: true,
      }),
  });
