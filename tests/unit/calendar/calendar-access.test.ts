import { beforeEach, describe, expect, it, vi } from 'vitest';
import CalendarLayout from '@/app/(app)/calendar/layout';
import { visibleNavItems } from '@/lib/nav';
import messages from '@/messages/uk.json';
import type { BuiltinRole } from '@/server/authz/types';
import { roleContext } from '../authz/fixtures';

const session = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: async () => ({ auth: session.auth }),
}));
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({ 'x-pathname': '/calendar?date=2026-11-18' }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock('next-intl/server', () => ({ getMessages: async () => messages }));

const open = (role: BuiltinRole, aal: 'aal1' | 'aal2') => {
  session.auth = roleContext(role, aal);
  return CalendarLayout({ children: null });
};
const navIds = (role: BuiltinRole) =>
  visibleNavItems(new Set(roleContext(role, 'aal2').grants.keys())).map(
    (item) => item.id,
  );

beforeEach(() => {
  session.auth = null;
});

describe('calendar access [ADR-025 §6]', () => {
  it.each([
    'HEAD_RECRUITER',
    'RECRUITER',
    'TEAM_LEAD',
    'HEAD_HR',
    'HR',
  ] as const)('%s gets the page and the section', async (role) => {
    await expect(open(role, 'aal1')).resolves.toBeTruthy();
    expect(navIds(role)).toContain('calendar');
  });

  it('gives an aal2 Admin the page', async () => {
    await expect(open('ADMIN', 'aal2')).resolves.toBeTruthy();
  });

  it.each(['aal1', 'aal2'] as const)(
    'answers Finance on %s with 404 and no section',
    async (aal) => {
      await expect(open('FINANCE', aal)).rejects.toThrow('NOT_FOUND');
      expect(navIds('FINANCE')).not.toContain('calendar');
    },
  );

  it('sends an Admin without the second factor to verify and keeps the deep link', async () => {
    await expect(open('ADMIN', 'aal1')).rejects.toThrow(
      `REDIRECT /mfa/verify?next=${encodeURIComponent('/calendar?date=2026-11-18')}`,
    );
  });
});
