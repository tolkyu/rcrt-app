import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const candidatePolygraphQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: queryKeys.candidatePolygraph(candidateId, applicationId),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/polygraph`,
        {
          schema: async () =>
            (await import('@/lib/schemas/polygraph-read')).polygraphReadSchema,
          signal,
          background: true,
        },
      ),
  });

export const candidatePolygraphAssigneesQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: [
      ...queryKeys.candidatePolygraph(candidateId, applicationId),
      'assignees',
    ],
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/polygraph/assignees`,
        {
          schema: async () =>
            (await import('@/lib/schemas/polygraph')).polygraphAssigneesSchema,
          signal,
          background: true,
        },
      ),
  });

export const requestPolygraphPlanning = (
  applicationId: string,
  signal?: AbortSignal,
) =>
  apiRequest(
    `/applications/${encodeURIComponent(applicationId)}/polygraph?includePlanning=true`,
    {
      schema: async () =>
        (await import('@/lib/schemas/polygraph-read'))
          .polygraphPlanningReadSchema,
      ...(signal ? { signal } : {}),
      background: true,
    },
  );

export const candidatePolygraphPlanningQuery = (
  candidateId: string,
  applicationId: string,
) =>
  queryOptions({
    queryKey: [
      ...queryKeys.candidatePolygraph(candidateId, applicationId),
      'planning',
    ],
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) => requestPolygraphPlanning(applicationId, signal),
  });

export const polygraphPlacesQuery = () =>
  queryOptions({
    queryKey: queryKeys.polygraphLocations(),
    retry: retryServerErrors,
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiRequest('/polygraph-locations', {
        schema: async () =>
          (await import('@/lib/schemas/polygraph-location'))
            .polygraphLocationOptionsSchema,
        signal,
        background: true,
      }),
  });
