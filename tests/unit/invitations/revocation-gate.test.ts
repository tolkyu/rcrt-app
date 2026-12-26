import {
  QueryClient,
  QueryClientProvider,
  useMutation,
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
import { createElement, Fragment, type ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditRolesDialog } from '@/components/settings/edit-roles-dialog';
import { UserActivationDialog } from '@/components/settings/user-activation-dialog';
import { queryKeys } from '@/lib/query-keys';
import type { UserDetail } from '@/lib/schemas/user';
import messages from '@/messages/uk.json';

const gambling = {
  id: '00000000-0000-4000-8000-00000000000a',
  name: 'Гемблінг',
};
const update = vi.hoisted(() => vi.fn());
const gamblingItem = vi.hoisted(() => ({
  id: '00000000-0000-4000-8000-00000000000a',
  name: 'Гемблінг',
}));
vi.mock('@/lib/queries/settings', () => ({
  settingsVerticalsQuery: () => ({
    queryKey: ['verticals'],
    queryFn: () => Promise.resolve({ items: [gamblingItem] }),
  }),
}));
vi.mock('@/lib/queries/user-detail', () => ({
  openApplicationsQuery: () => ({
    queryKey: ['open-applications'],
    queryFn: () => Promise.resolve({ total: 0, items: [] }),
  }),
  openPolygraphsQuery: () => ({
    queryKey: ['open-polygraphs'],
    queryFn: () => Promise.resolve({ total: 0, items: [] }),
  }),
  settingsUsersKey: ['settings', 'users'],
  updateUserRolesRequest: update,
  useAdoptUserVersion: () => () => undefined,
  useRefreshUserCard: () => () => Promise.resolve(),
  userRolesMutationKey: (id: string) => ['roles', id],
  userActivationMutationKey: (id: string) => ['activation', id],
  userReassignMutationKey: (id: string) => ['reassign', id],
  userActivationRequests: { deactivate: vi.fn(), reactivate: vi.fn() },
}));
vi.mock('@/components/settings/open-applications-section', () => ({
  OpenApplicationsSection: () => null,
}));
vi.mock('@/components/settings/open-polygraphs-section', () => ({
  OpenPolygraphsSection: () => null,
}));
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const id = '00000000-0000-4000-8000-000000000001';
const detailWith = (pending: number) =>
  ({
    id,
    fullName: 'Ірина Мельник',
    version: 3,
    status: 'ACTIVE',
    lastActiveAdmin: false,
    roles: [
      { role: 'HEAD_RECRUITER', vertical: gambling },
      { role: 'RECRUITER', vertical: gambling },
    ],
    inviteRight: {
      enabled: true,
      pendingCount: pending,
      pendingRoles: Array.from({ length: pending }, () => [
        { role: 'RECRUITER', verticalId: gambling.id },
      ]),
      pairs: [],
    },
  }) as unknown as UserDetail;

const mount = (Dialog: ComponentType<{ detail: UserDetail }>) => {
  let answer: (detail: UserDetail) => void = () => undefined;
  const load = vi.fn(
    () =>
      new Promise<UserDetail>((resolve) => {
        answer = resolve;
      }),
  );
  const client = new QueryClient();
  client.setQueryData(queryKeys.settingsUser(id), detailWith(0));
  function Card() {
    const { data } = useQuery({
      queryKey: queryKeys.settingsUser(id),
      queryFn: load,
      staleTime: Infinity,
    });
    return createElement(Dialog, { detail: data! });
  }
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
  return {
    load,
    answer: (pending: number) => answer(detailWith(pending)),
  };
};
const shared = {
  onClose: () => undefined,
  onFocusHeading: () => undefined,
  onFocusTrigger: () => undefined,
};
const disabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the revocation count is checked before a destructive confirmation [D210, ROLE-05]', () => {
  it('blocks deactivation until the fresh count arrives', async () => {
    const card = mount(({ detail }) =>
      createElement(UserActivationDialog, {
        detail,
        reactivate: false,
        ...shared,
      }),
    );
    const dialog = screen.getByRole('alertdialog');
    const confirm = () =>
      within(dialog).getByRole('button', {
        name: messages.settings.users.drawer.activation.deactivate,
      });
    await waitFor(() => expect(card.load).toHaveBeenCalled());
    expect(disabled(confirm())).toBe(true);
    card.answer(2);
    await waitFor(() => expect(disabled(confirm())).toBe(false));
    expect(within(dialog).getByText(/: 2\./)).toBeTruthy();
  });

  it('blocks the role removal confirmation until the fresh count arrives', async () => {
    const card = mount(({ detail }) =>
      createElement(EditRolesDialog, {
        detail,
        isSelf: false,
        canListVerticals: true,
        ...shared,
      }),
    );
    await waitFor(() => expect(card.load).toHaveBeenCalled());
    card.answer(0);
    await screen.findAllByRole('checkbox', {
      name: new RegExp(messages.common.roles.HEAD_RECRUITER),
    });
    fireEvent.click(
      screen.getAllByRole('checkbox', {
        name: new RegExp(messages.common.roles.HEAD_RECRUITER),
        checked: true,
      })[0]!,
    );
    const save = () =>
      screen.getByRole('button', {
        name: messages.settings.users.drawer.rolesDialog.submit,
      });
    await waitFor(() => expect(disabled(save())).toBe(false));
    fireEvent.click(save());
    const confirm = screen.getByRole('alertdialog');
    const button = () =>
      within(confirm).getByRole('button', {
        name: messages.settings.users.drawer.rolesDialog.confirmSubmit,
      });
    expect(disabled(button())).toBe(true);
    await waitFor(() => expect(card.load).toHaveBeenCalledTimes(2));
    card.answer(2);
    await waitFor(() => expect(disabled(button())).toBe(false));
    expect(within(confirm).getByText(/: 2\./)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('the dialogs stay open during a handover [ROLE-06]', () => {
  it.each([
    ['deactivation', UserActivationDialog, 'alertdialog'],
    ['role removal', EditRolesDialog, 'dialog'],
  ] as const)('locks Escape and cancel in the %s dialog', async (...args) => {
    const [, Dialog, role] = args;
    const onClose = vi.fn();
    let release: () => void = () => undefined;
    function Handover() {
      const { mutate } = useMutation({
        mutationKey: ['reassign', id],
        mutationFn: () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      });
      return createElement('button', { onClick: () => mutate() }, 'start');
    }
    mount(({ detail }) =>
      createElement(
        Fragment,
        null,
        createElement(Handover),
        createElement(Dialog as typeof UserActivationDialog, {
          detail,
          reactivate: false,
          ...shared,
          onClose,
          ...{ isSelf: false, canListVerticals: true },
        }),
      ),
    );
    const dialog = screen.getByRole(role);
    const cancel = () =>
      within(dialog).getByRole('button', {
        name: messages.settings.common.cancel,
      });
    fireEvent.click(screen.getByText('start'));
    await waitFor(() => expect(disabled(cancel())).toBe(true));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(disabled(cancel())).toBe(false));
    fireEvent.click(cancel());
    expect(onClose).toHaveBeenCalled();
  });
});
