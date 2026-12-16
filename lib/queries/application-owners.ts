import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationOwners } from '@/lib/schemas/application';
import { retryServerErrors } from './vacancy-detail';

export const applicationOwnersQuery = (candidateId: string) =>
  queryOptions({
    queryKey: queryKeys.applicationOwners(candidateId),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }): Promise<ApplicationOwners> =>
      apiRequest(`/candidates/${candidateId}/application-owners`, {
        schema: async () =>
          (await import('@/lib/schemas/application')).applicationOwnersSchema,
        signal,
        background: true,
      }),
  });
