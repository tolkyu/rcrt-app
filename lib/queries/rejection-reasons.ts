import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { RejectionReasonOptions } from '@/lib/schemas/application';
import { retryServerErrors } from './vacancy-detail';

export const rejectionReasonsQuery = () =>
  queryOptions({
    queryKey: queryKeys.rejectionReasons(),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }): Promise<RejectionReasonOptions> =>
      apiRequest('/rejection-reasons', {
        schema: async () =>
          (await import('@/lib/schemas/application'))
            .rejectionReasonOptionsSchema,
        signal,
        background: true,
      }),
  });
