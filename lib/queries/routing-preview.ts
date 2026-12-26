import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { RoutingPreview } from '@/lib/schemas/routing-submit';
import { retryServerErrors } from './vacancy-detail';

export const routingPreviewQuery = (
  candidateId: string,
  positionId: string,
  sourceApplicationId?: string,
) =>
  queryOptions({
    queryKey: queryKeys.routingPreview(
      candidateId,
      positionId,
      sourceApplicationId,
    ),
    retry: retryServerErrors,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }): Promise<RoutingPreview> =>
      apiRequest(
        `/applications/routing-preview?${new URLSearchParams({
          candidateId,
          positionId,
          ...(sourceApplicationId ? { sourceApplicationId } : {}),
        })}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/routing-submit')).routingPreviewSchema,
          signal,
          background: true,
        },
      ),
  });
