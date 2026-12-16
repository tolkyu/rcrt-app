import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidateTransferOptionsQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.candidateTransferOptions(id),
    gcTime: 0,
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/candidates/${encodeURIComponent(id)}/transfer-options`, {
        schema: async () =>
          (await import('@/lib/schemas/candidate-transfer'))
            .candidateTransferOptionsSchema,
        signal,
        background: true,
      }),
  });
