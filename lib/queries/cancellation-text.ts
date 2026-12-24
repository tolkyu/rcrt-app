import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const cancellationTextQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: queryKeys.cancellationText(candidateId, applicationId),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/cancellation-text`,
        {
          schema: async () =>
            (await import('@/lib/schemas/candidate-email'))
              .cancellationTextSchema,
          signal,
          background: true,
        },
      ),
  });
