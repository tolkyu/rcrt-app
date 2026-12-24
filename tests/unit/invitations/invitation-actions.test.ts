import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvitationActions } from '@/components/invitations/invitation-actions';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { OwnInvitePage } from '@/lib/schemas/invite';
import messages from '@/messages/uk.json';

const requests = vi.hoisted(() => ({
  resend: vi.fn(),
  revoke: vi.fn(),
  reinvite: vi.fn(),
}));
vi.mock('@/lib/queries/user-detail', () => ({ userInviteRequests: requests }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const drawer = messages.settings.users.drawer;
type Invite = OwnInvitePage['items'][number];

const pending: Invite = {
  userId: '00000000-0000-4000-8000-000000000001',
  fullName: 'Олена Коваль',
  email: 'olena@demo.test',
  status: 'INVITED',
  roles: [],
  sentAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2026-12-08T10:00:00.000Z',
  actions: { resend: true, revoke: true, reinvite: false },
  managedByAdmin: false,
};

const mount = (invite: Invite = pending) => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.ownInvites(), {
    pages: [{ items: [invite], nextCursor: null }],
    pageParams: [null],
  });
  const view = () =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        timeZone: 'Europe/Kyiv',
        children: createElement(InvitationActions, {
          invite:
            client.getQueryData<{ pages: OwnInvitePage[] }>(
              queryKeys.ownInvites(),
            )?.pages[0]?.items[0] ?? invite,
          roles: 'Рекрутер',
        }),
      }),
    );
  const rendered = render(view());
  const unsubscribe = client
    .getQueryCache()
    .subscribe(() => rendered.rerender(view()));
  return { client, unsubscribe };
};
const statusOf = (client: QueryClient) =>
  client.getQueryData<{ pages: OwnInvitePage[] }>(queryKeys.ownInvites())!
    .pages[0]!.items[0]!.status;
const button = (name: string) =>
  screen.getByRole('button', { name: `${name}: ${pending.fullName}` });
const confirmRevoke = () => {
  fireEvent.click(button(drawer.revoke));
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: drawer.revokeDialog.submit,
    }),
  );
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('InvitationActions [D210, ROLE-05]', () => {
  it('names each action after the person', () => {
    mount();
    expect(button(drawer.resend)).toBeTruthy();
    expect(button(drawer.revoke)).toBeTruthy();
  });

  it('offers nothing on a row the Admin manages', () => {
    mount({ ...pending, managedByAdmin: true });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(messages.invitations.managedByAdmin)).toBeTruthy();
  });

  it('shows the revocation at once and restores the row when it fails', async () => {
    let fail: (reason: Error) => void = () => undefined;
    requests.revoke.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const { client } = mount();
    confirmRevoke();
    await waitFor(() => expect(statusOf(client)).toBe('REVOKED'));
    fail(new ApiError(409, 'STALE_STATE'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(statusOf(client)).toBe('INVITED');
    expect(toast.error).toHaveBeenCalledWith(messages.settings.common.conflict);
  });

  it('sends one request and drops the cache when the right is gone', async () => {
    requests.resend.mockRejectedValue(new ApiError(404, 'NOT_FOUND'));
    const { client } = mount();
    fireEvent.click(button(drawer.resend));
    fireEvent.click(button(drawer.resend));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(requests.resend).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(messages.invitations.gone);
    expect(client.getQueryData(queryKeys.ownInvites())).toBeUndefined();
  });
});
