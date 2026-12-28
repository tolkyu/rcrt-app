import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidateOfferQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: queryKeys.candidateOffer(candidateId, applicationId),
    retry: retryServerErrors,
    staleTime: 30_000,
    queryFn: ({ signal }) =>
      apiRequest(`/applications/${encodeURIComponent(applicationId)}/offer`, {
        schema: async () =>
          (await import('@/lib/schemas/offer-read')).offerViewSchema,
        signal,
        background: true,
      }),
  });

export const offerSignersQuery = (candidateId: string, applicationId: string) =>
  queryOptions({
    queryKey: [
      ...queryKeys.candidateOffer(candidateId, applicationId),
      'signers',
    ],
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/offer/signers`,
        {
          schema: async () =>
            (await import('@/lib/schemas/offer')).offerSignersSchema,
          signal,
          background: true,
        },
      ),
  });
