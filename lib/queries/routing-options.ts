import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { RoutingOptions } from '@/lib/schemas/routing';
import { retryServerErrors } from './vacancy-detail';

export const routingOptionsQuery = (applicationId: string) =>
  queryOptions({
    queryKey: queryKeys.routingOptions(applicationId),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }): Promise<RoutingOptions> =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/routing-options`,
        {
          schema: async () =>
            (await import('@/lib/schemas/routing')).routingOptionsSchema,
          signal,
          background: true,
        },
      ),
  });
