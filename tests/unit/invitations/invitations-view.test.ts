import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvitationsView } from '@/components/invitations/invitations-view';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/invitations', () => ({
  ownInvitesQuery: () => ({
    queryKey: ['invitations'],
    queryFn: load,
    initialPageParam: null,
    getNextPageParam: () => null,
    retry: false,
  }),
  createInviteRequest: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/components/shell/page-header', () => ({ PageHeader: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('InvitationsView [D210, ROLE-05]', () => {
  it.each([403, 404])(
    'drops the rows and the cache when a refetch answers %s',
    async (status) => {
      load.mockResolvedValueOnce({
        items: [
          {
            userId: '00000000-0000-4000-8000-000000000001',
            fullName: 'Олена Коваль',
            email: 'olena@demo.test',
            status: 'INVITED',
            roles: [],
            sentAt: '2026-12-01T10:00:00.000Z',
            expiresAt: '2026-12-08T10:00:00.000Z',
            actions: { resend: true, revoke: true, reinvite: false },
            managedByAdmin: false,
          },
        ],
        nextCursor: null,
      });
      load.mockRejectedValue(new ApiError(status, 'NOT_FOUND'));
      const client = new QueryClient();
      render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(NextIntlClientProvider, {
            locale: 'uk',
            messages,
            timeZone: 'Europe/Kyiv',
            children: createElement(InvitationsView, { pairs: [] }),
          }),
        ),
      );
      expect((await screen.findAllByText('Олена Коваль')).length).toBe(2);
      await client.refetchQueries({ queryKey: queryKeys.ownInvites() });
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(screen.queryByText('Олена Коваль')).toBeNull();
      expect(screen.getByRole('alert').textContent).toBe(
        messages.invitations.gone,
      );
      expect(client.getQueryData(queryKeys.ownInvites())).toBeUndefined();
    },
  );
});
