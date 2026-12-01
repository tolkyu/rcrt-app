import { beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatesLayout from '@/app/(app)/candidates/layout';
import { requireReadGrant } from '@/app/(app)/_lib/require-read-grant';
import type { PermissionCode } from '@/server/authz/permissions';

const { nav, session, headerList } = vi.hoisted(() => ({
  nav: {
    redirect: vi.fn((href: string) => {
      throw new Error(`redirect:${href}`);
    }),
    notFound: vi.fn(() => {
      throw new Error('not-found');
    }),
  },
  session: { requireSession: vi.fn() },
  headerList: { path: '/candidates?stage=OFFER' as string | null },
}));
vi.mock('next/navigation', () => nav);
vi.mock('next/headers', () => ({
  headers: async () => ({ get: () => headerList.path }),
}));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({ candidates: {}, common: {}, states: {} }),
}));
vi.mock('@/app/(app)/_lib/session', () => session);

const caller = (granted: PermissionCode[], withheld: PermissionCode[] = []) =>
  session.requireSession.mockResolvedValue({
    auth: {
      grants: new Map(granted.map((code) => [code, [{}]])),
      mfaWithheld: new Set(withheld),
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  headerList.path = '/candidates?stage=OFFER';
});

describe('the candidates layout gate [VIS-02, D63]', () => {
  it('answers 404 to a caller without candidate.read (Finance)', async () => {
    caller(['vacancy.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      'not-found',
    );
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('sends a read withheld until aal2 to the 2FA step-up and keeps the page address', async () => {
    caller([], ['candidate.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      `redirect:/mfa/verify?next=${encodeURIComponent('/candidates?stage=OFFER')}`,
    );
  });

  it('falls back to the bare step-up when the address is unsafe', async () => {
    headerList.path = '//evil.example';
    caller([], ['candidate.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      'redirect:/mfa/verify',
    );
  });

  it('lets a caller with the grant through and provides only the list namespaces', async () => {
    caller(['candidate.read']);
    const element = (await CandidatesLayout({ children: 'page' })) as {
      props: { messages: Record<string, unknown>; children: string };
    };
    expect(Object.keys(element.props.messages).sort()).toEqual([
      'candidates',
      'common',
      'states',
    ]);
    expect(element.props.children).toBe('page');
  });

  it('is the same gate for any permission: a vacancy reader is not a candidate reader', async () => {
    caller(['vacancy.read']);
    await expect(requireReadGrant('vacancy.read')).resolves.toBeDefined();
    await expect(requireReadGrant('candidate.read')).rejects.toThrow(
      'not-found',
    );
  });
});
