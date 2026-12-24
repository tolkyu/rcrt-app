import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const cancellationTextQuery = (applicationId: string) =>
  queryOptions({
    queryKey: queryKeys.cancellationText(applicationId),
    retry: retryServerErrors,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/cancellation-text`,
        {
          schema: async () =>
            (await import('@/lib/schemas/cancellation-text'))
              .cancellationTextSchema,
          signal,
          background: true,
        },
      ),
  });
