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
import { UserInviteRight } from '@/components/settings/user-invite-right';
import { ApiError } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { UserDetail } from '@/lib/schemas/user';
import messages from '@/messages/uk.json';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/user-detail', () => ({
  userInviteRightRequest: request,
  userInviteRightMutationKey: (id: string) => ['card', id, 'invite-right'],
  userCardMutationKey: (id: string) => ['card', id],
  useRefreshUserCard: () => () => Promise.resolve(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

const t = messages.settings.users.drawer.inviteRight;
const id = '00000000-0000-4000-8000-000000000001';

const mount = (enabled: boolean) => {
  const client = new QueryClient();
  const detail = {
    id,
    fullName: 'Ірина Мельник',
    version: 3,
    inviteRight: {
      enabled,
      pendingCount: 2,
      pairs: [
        {
          role: 'RECRUITER',
          vertical: { id: 'g', name: 'Гемблінг' },
          pendingCount: 2,
        },
      ],
    },
  } as unknown as UserDetail;
  client.setQueryData(queryKeys.settingsUser(id), detail);
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        timeZone: 'Europe/Kyiv',
        children: createElement(UserInviteRight, {
          detail: detail as Parameters<typeof UserInviteRight>[0]['detail'],
        }),
      }),
    ),
  );
  return () =>
    client.getQueryData<UserDetail>(queryKeys.settingsUser(id))!.inviteRight!
      .enabled;
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('UserInviteRight: the Admin switch «Може запрошувати» [D210, ROLE-05]', () => {
  it('grants at once', async () => {
    request.mockResolvedValue({});
    const enabled = mount(false);
    fireEvent.click(screen.getByRole('switch', { name: t.label }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(id, true, 3));
    expect(enabled()).toBe(true);
  });

  it('asks before switching off and states what will be revoked', async () => {
    request.mockResolvedValue({});
    const enabled = mount(true);
    fireEvent.click(screen.getByRole('switch', { name: t.label }));
    const dialog = screen.getByRole('alertdialog');
    expect(request).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/: 2\./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: t.offSubmit }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(id, false, 3));
    expect(enabled()).toBe(false);
  });

  it('restores the switch when the server refuses', async () => {
    request.mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    const enabled = mount(false);
    fireEvent.click(screen.getByRole('switch', { name: t.label }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        messages.settings.common.conflict,
      ),
    );
    expect(enabled()).toBe(false);
  });
});
