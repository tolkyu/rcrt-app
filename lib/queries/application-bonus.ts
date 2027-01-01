import { queryOptions } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api-client';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import type { ApplicationBonus } from '@/lib/schemas/bonus-parts';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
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
    queryFn: async ({ signal, client }): Promise<ApplicationBonus> => {
      const cardKey = queryKeys.candidate(candidateId);
      if (client.getQueryState(cardKey)?.fetchStatus === 'fetching')
        await client.fetchQuery({
          ...candidateCardQuery(candidateId),
          staleTime: 0,
        });
      signal.throwIfAborted();
      const card = client.getQueryData<CandidateCard>(cardKey);
      const current = card?.applications?.find(
        (item) => item.id === applicationId,
      );
      if (card?.applications && !current) return { terms: null, parts: [] };
      if (current && current.version !== version)
        return client.fetchQuery(
          applicationBonusQuery(candidateId, applicationId, current.version),
        );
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
