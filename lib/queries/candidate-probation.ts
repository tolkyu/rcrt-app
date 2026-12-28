import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidateProbationQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: queryKeys.candidateProbation(candidateId, applicationId),
    retry: retryServerErrors,
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/probation`,
        {
          schema: async () =>
            (await import('@/lib/schemas/probation')).probationViewSchema,
          signal,
          background: true,
        },
      ),
  });
