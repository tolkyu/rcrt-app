import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const polygraphQueueQuery = () =>
  infiniteQueryOptions({
    queryKey: queryKeys.polygraphQueue(),
    initialPageParam: null as string | null,
    retry: retryServerErrors,
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        `/polygraph/queue${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/polygraph-queue'))
              .polygraphQueueSchema,
          signal,
          background: pageParam === null,
        },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
