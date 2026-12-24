import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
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

const detailWith = (enabled: boolean, pendingCount: number) =>
  ({
    id,
    fullName: 'Ірина Мельник',
    version: 3,
    inviteRight: {
      enabled,
      pendingCount,
      pendingRoles: [],
      pairs: [
        {
          role: 'RECRUITER',
          vertical: { id: 'g', name: 'Гемблінг' },
          pendingCount,
        },
      ],
    },
  }) as unknown as UserDetail;

const load = vi.fn<() => Promise<UserDetail>>();

function Card() {
  const { data } = useQuery({
    queryKey: queryKeys.settingsUser(id),
    queryFn: load,
    staleTime: Infinity,
    retry: false,
  });
  return createElement(UserInviteRight, {
    detail: data as Parameters<typeof UserInviteRight>[0]['detail'],
  });
}

const mount = (enabled: boolean) => {
  const client = new QueryClient();
  client.setQueryData(queryKeys.settingsUser(id), detailWith(enabled, 0));
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        timeZone: 'Europe/Kyiv',
        children: createElement(Card),
      }),
    ),
  );
  return () =>
    client.getQueryData<UserDetail>(queryKeys.settingsUser(id))!.inviteRight!
      .enabled;
};
const switchOff = () => {
  fireEvent.click(screen.getByRole('switch', { name: t.label }));
  return screen.getByRole('alertdialog');
};
const submit = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLButtonElement>('button', {
    name: t.offSubmit,
  });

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

  it('cannot confirm while the count is checked, then shows the new number', async () => {
    let answer: (detail: UserDetail) => void = () => undefined;
    load.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    request.mockResolvedValue({});
    mount(true);
    const dialog = switchOff();
    expect(submit(dialog).disabled).toBe(true);
    expect(within(dialog).getByRole('status').textContent).toBe(
      messages.states.loading,
    );
    answer(detailWith(true, 2));
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
    expect(within(dialog).getByText(/: 2\./)).toBeTruthy();
    fireEvent.click(submit(dialog));
    await waitFor(() => expect(request).toHaveBeenCalledWith(id, false, 3));
  });

  it('keeps the confirmation closed to submit after a failed check until a retry works', async () => {
    load.mockRejectedValueOnce(new ApiError(500, 'INTERNAL'));
    load.mockResolvedValue(detailWith(true, 1));
    mount(true);
    const dialog = switchOff();
    const retry = await within(dialog).findByRole('button', {
      name: messages.common.retry,
    });
    expect(submit(dialog).disabled).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(submit(dialog).disabled).toBe(false));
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
