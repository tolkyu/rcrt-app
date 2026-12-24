import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InviteTeamDialog,
  type TeamPair,
} from '@/components/invitations/invite-team-dialog';
import { ApiError } from '@/lib/api-client';
import messages from '@/messages/uk.json';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/invitations', () => ({ createInviteRequest: create }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const t = messages.invitations;
const form = messages.settings.users.inviteDialog;
const gambling: TeamPair = {
  role: 'RECRUITER',
  verticalId: '00000000-0000-4000-8000-00000000000a',
  verticalName: 'Гемблінг',
};
const crypto: TeamPair = {
  role: 'RECRUITER',
  verticalId: '00000000-0000-4000-8000-00000000000b',
  verticalName: 'Крипто',
};

const mount = (pairs: readonly TeamPair[], client = new QueryClient()) => {
  const onShowUser = vi.fn();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        timeZone: 'Europe/Kyiv',
        children: createElement(InviteTeamDialog, {
          pairs,
          onClose: vi.fn(),
          onShowUser,
        }),
      }),
    ),
  );
  return { onShowUser };
};
const fill = () => {
  fireEvent.change(screen.getByLabelText(new RegExp(form.nameLabel)), {
    target: { value: 'Олена Коваль' },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(form.emailLabel)), {
    target: { value: 'olena@demo.test' },
  });
};
const send = () =>
  fireEvent.click(screen.getByRole('button', { name: form.submit }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('InviteTeamDialog [D210, ROLE-05]', () => {
  it('preselects the only vertical', () => {
    mount([gambling]);
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('asks for a choice between two verticals and sends nothing without it', () => {
    mount([gambling, crypto]);
    fill();
    send();
    expect(screen.getByText(form.errors.rolesRequired)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['INVITE_EMAIL_UNAVAILABLE', t.errors.duplicate],
    ['RATE_LIMITED', t.errors.limit],
  ])('explains %s', async (code, text) => {
    create.mockRejectedValue(new ApiError(409, code));
    mount([gambling]);
    fill();
    send();
    await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
  });

  it('drops the cached list when the right is gone', async () => {
    create.mockRejectedValue(new ApiError(403, 'FORBIDDEN'));
    const client = new QueryClient();
    client.setQueryData(['invitations'], { pages: [], pageParams: [] });
    mount([gambling], client);
    fill();
    send();
    await waitFor(() =>
      expect(client.getQueryData(['invitations'])).toBeUndefined(),
    );
  });

  it('links the own earlier invitation to its row', async () => {
    create.mockRejectedValue(
      new ApiError(409, 'INVITE_OWN', [], { userId: 'user-7' }),
    );
    const { onShowUser } = mount([gambling]);
    fill();
    send();
    fireEvent.click(
      await screen.findByRole('button', { name: form.errors.showInList }),
    );
    expect(screen.getByText(t.errors.own)).toBeTruthy();
    expect(onShowUser).toHaveBeenCalledWith('user-7');
  });
});
