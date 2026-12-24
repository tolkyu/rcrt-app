import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';

export const ownInvitesQuery = () =>
  infiniteQueryOptions({
    queryKey: queryKeys.ownInvites(),
    initialPageParam: null as string | null,
    retry: retryServerErrors,
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        `/invites${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/invite')).ownInvitePageSchema,
          signal,
          background: pageParam === null,
        },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });

export const createInviteRequest = (body: {
  readonly fullName: string;
  readonly email: string;
  readonly roles: readonly { role: string; verticalId: string }[];
}) =>
  apiRequest('/invites', {
    method: 'POST',
    body,
    schema: async () =>
      (await import('@/lib/schemas/auth')).createInviteResponseSchema,
  });
