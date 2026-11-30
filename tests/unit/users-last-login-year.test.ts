// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersView } from '@/components/settings/users-view';
import { usersQuery } from '@/lib/queries/settings';
import type { UserListItem } from '@/lib/schemas/user';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

const USER = '4f9a2c1e-7b3d-4e58-9a61-0c2d8e7f1b34';

const user = (lastLoginAt: string | null): UserListItem => ({
  id: USER,
  fullName: 'Тарас Шевченко',
  email: 'taras.tl@demo',
  status: 'ACTIVE',
  inviteExpiresAt: null,
  roles: [],
  mfa: { state: 'ENABLED', factors: 1, lockedUntil: null },
  lastLoginAt,
});

const renderedLastLogin = (now: string, lastLoginAt: string | null) => {
  vi.setSystemTime(new Date(now));
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(usersQuery({}).queryKey, {
    pages: [{ items: [user(lastLoginAt)], total: 1, nextCursor: null }],
    pageParams: [null],
  });
  const { container } = render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(UsersView, {
          currentUserId: crypto.randomUUID(),
          canListVerticals: false,
          canReadAudit: false,
        }),
      }),
    }),
  );
  const cells = within(container.querySelector('tbody')!).getAllByRole('cell');
  return cells[3]!.textContent;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('«Останній вхід» decides "this year" in Kyiv time', () => {
  it.each([
    [
      'the last second of the Kyiv year, same instant',
      '2026-12-31T21:59:59Z',
      '2026-12-31T21:59:59Z',
      '31.12, 23:59',
    ],
    [
      'the first second of the Kyiv year, same instant',
      '2026-12-31T22:00:00Z',
      '2026-12-31T22:00:00Z',
      '01.01, 00:00',
    ],
    [
      'one second after the Kyiv New Year, a sign-in just before it',
      '2026-12-31T22:00:00Z',
      '2026-12-31T21:59:59Z',
      '31.12.2026',
    ],
    [
      'a sign-in after midnight in Kyiv but still 31 December in UTC',
      '2027-01-01T00:30:00Z',
      '2026-12-31T22:00:00Z',
      '01.01, 00:00',
    ],
    [
      'a sign-in on the last second of the previous Kyiv year',
      '2026-06-15T09:00:00Z',
      '2025-12-31T21:59:59Z',
      '31.12.2025',
    ],
  ])('%s', (_name, now, lastLoginAt, expected) => {
    expect(renderedLastLogin(now, lastLoginAt)).toBe(expected);
  });

  it('shows «Входів не було» for a user who never signed in', () => {
    expect(renderedLastLogin('2026-12-31T22:00:00Z', null)).toBe(
      messages.settings.users.lastLoginNever,
    );
  });
});
