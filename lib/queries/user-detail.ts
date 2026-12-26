import {
  infiniteQueryOptions,
  queryOptions,
  useQueryClient,
} from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { retryServerErrors } from '@/lib/queries/vacancy-detail';
import { queryKeys } from '@/lib/query-keys';
import type { UserDetail } from '@/lib/schemas/user';

export const userDetailQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.settingsUser(id),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/users/${id}`, {
        schema: async () =>
          (await import('@/lib/schemas/user')).userDetailSchema,
        signal,
      }),
  });

export const userEventsQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.settingsUserEvents(id),
    initialPageParam: null as string | null,
    retry: retryServerErrors,
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        `/users/${id}/events${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/user')).userEventPageSchema,
          signal,
        },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });

const userSchemas = () => import('@/lib/schemas/user');
const openApplicationSchemas = () => import('@/lib/schemas/open-applications');

export const openApplicationsQuery = (
  id: string,
  keepVerticalIds: readonly string[],
) => {
  const keep = [...keepVerticalIds].sort().join(',');
  return queryOptions({
    queryKey: [...queryKeys.settingsUser(id), 'open-applications', keep],
    staleTime: 0,
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(
        `/users/${id}/open-applications${keep ? `?keepVerticalIds=${keep}` : ''}`,
        {
          schema: async () =>
            (await openApplicationSchemas()).openApplicationsSchema,
          signal,
        },
      ),
  });
};

export const openPolygraphsQuery = (
  id: string,
  keepVerticalIds: readonly string[],
) => {
  const keep = [...keepVerticalIds].sort().join(',');
  return queryOptions({
    queryKey: [...queryKeys.settingsUser(id), 'open-polygraphs', keep],
    staleTime: 0,
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(
        `/users/${id}/open-polygraphs${keep ? `?keepVerticalIds=${keep}` : ''}`,
        {
          schema: async () =>
            (await openApplicationSchemas()).openPolygraphsSchema,
          signal,
        },
      ),
  });
};

export const handOverPolygraphRequest = (
  applicationId: string,
  body: { expectedVersion: number; hrUserId: string; handover: true },
  key: string,
) =>
  apiRequest(`/applications/${applicationId}/polygraph/assign`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await import('@/lib/schemas/application')).applicationSchema,
  });

export const reassignApplicationsRequest = (
  body: {
    reason: string;
    items: readonly {
      applicationId: string;
      ownerId: string;
      expectedVersion: number;
    }[];
  },
  key: string,
) =>
  apiRequest('/applications/reassign-owner', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: async () =>
      (await openApplicationSchemas()).reassignedApplicationsSchema,
  });

export const userReassignMutationKey = (id: string) =>
  [...queryKeys.settingsUser(id), 'reassign'] as const;

export const settingsUsersKey = ['settings', 'users'] as const;

export const userInviteRequests = {
  resend: (id: string) =>
    apiRequest(`/users/${id}/invite/resend`, {
      method: 'POST',
      schema: async () => (await userSchemas()).userInviteSentSchema,
    }),
  revoke: (id: string) =>
    apiRequest(`/users/${id}/invite/revoke`, {
      method: 'POST',
      schema: async () => (await userSchemas()).userInviteRevokedSchema,
    }),
  reinvite: (id: string) =>
    apiRequest(`/users/${id}/invite`, {
      method: 'POST',
      schema: async () => (await userSchemas()).userInviteSentSchema,
    }),
  changeEmail: (id: string, email: string, expectedVersion: number) =>
    apiRequest(`/users/${id}/email`, {
      method: 'PUT',
      body: { email, expectedVersion },
      schema: async () => (await userSchemas()).userEmailChangedSchema,
    }),
};

export const updateUserRolesRequest = (
  id: string,
  roles: readonly { role: string; verticalId: string | null }[],
  expectedVersion: number,
) =>
  apiRequest(`/users/${id}/roles`, {
    method: 'PUT',
    body: { roles, expectedVersion },
    schema: async () => (await userSchemas()).userRolesUpdatedSchema,
  });

export const userCardMutationKey = (id: string) => queryKeys.settingsUser(id);

export const userRolesMutationKey = (id: string) =>
  [...userCardMutationKey(id), 'roles'] as const;

export const userActivationMutationKey = (id: string) =>
  [...userCardMutationKey(id), 'activation'] as const;

export const userActivationRequests = {
  deactivate: (id: string, expectedVersion: number, reason: string) =>
    apiRequest(`/users/${id}/deactivate`, {
      method: 'POST',
      body: { expectedVersion, reason },
      schema: async () => (await userSchemas()).userActivationUpdatedSchema,
    }),
  reactivate: (
    id: string,
    expectedVersion: number,
    roles: readonly { role: string; verticalId: string | null }[],
  ) =>
    apiRequest(`/users/${id}/reactivate`, {
      method: 'POST',
      body: { expectedVersion, roles },
      schema: async () => (await userSchemas()).userActivationUpdatedSchema,
    }),
};

export const userInviteRightRequest = (
  id: string,
  enabled: boolean,
  expectedVersion: number,
) =>
  apiRequest(`/users/${id}/invite-right`, {
    method: 'PUT',
    body: { enabled, expectedVersion },
    schema: async () => (await userSchemas()).inviteRightUpdatedSchema,
  });

export const userInviteRightMutationKey = (id: string) =>
  [...userCardMutationKey(id), 'invite-right'] as const;

export const userInviteMutationKey = (id: string) =>
  [...userCardMutationKey(id), 'invite'] as const;

export function useAdoptUserVersion(id: string) {
  const queryClient = useQueryClient();
  return (version: number, patch: Partial<UserDetail> = {}) =>
    queryClient.setQueryData<UserDetail>(
      queryKeys.settingsUser(id),
      (current) =>
        current && current.version < version
          ? { ...current, ...patch, version }
          : current,
    );
}

export function useRefreshUserCard(id: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.settingsUser(id) }),
      queryClient.invalidateQueries({ queryKey: settingsUsersKey }),
      queryClient.invalidateQueries({ queryKey: ['settings', 'audit'] }),
    ]);
}
