import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidatePhotoQuery = (candidateId: string, fileId: string) =>
  queryOptions({
    queryKey: queryKeys.candidatePhoto(candidateId, fileId),
    retry: retryServerErrors,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      apiRequest(
        `/files/${encodeURIComponent(fileId)}/url?disposition=inline`,
        {
          schema: async () =>
            (await import('@/lib/schemas/candidate-file'))
              .fileUrlResponseSchema,
          signal,
          background: true,
        },
      ),
  });
