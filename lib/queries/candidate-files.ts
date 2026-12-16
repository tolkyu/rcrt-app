import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidateFilesQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.candidateFiles(id),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/candidates/${encodeURIComponent(id)}/files`, {
        schema: async () =>
          (await import('@/lib/schemas/candidate-file')).candidateFilesSchema,
        signal,
        background: true,
      }),
  });
