import { queryOptions } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
export const applicationBonusQuery = (
  candidateId: string,
  applicationId: string,
  version: number,
) =>
  queryOptions({
    queryKey: queryKeys.candidateBonus(candidateId, applicationId, version),
    retry: retryServerErrors,
    queryFn: async ({ signal }) => {
      try {
        return await apiRequest(
          `/applications/${encodeURIComponent(applicationId)}/bonus`,
          {
            signal,
            background: true,
            schema: async () =>
              (await import('@/lib/schemas/bonus-parts'))
                .applicationBonusSchema,
          },
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          return { terms: null, parts: [] };
        throw error;
      }
    },
  });
