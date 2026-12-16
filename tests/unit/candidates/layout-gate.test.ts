import { beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatesLayout from '@/app/(app)/candidates/layout';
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
  getMessages: async () => ({
    candidates: {},
    common: {},
    errors: {},
    states: {},
    vacancies: {},
  }),
}));
vi.mock('@/app/(app)/_lib/session', () => session);

const caller = (granted: PermissionCode[], withheld: PermissionCode[] = []) =>
  session.requireSession.mockResolvedValue({
    auth: {
      grants: new Map(granted.map((code) => [code, [{}]])),
      mfaWithheld: new Set(withheld),
    },
  });
const encode = encodeURIComponent;

beforeEach(() => {
  vi.clearAllMocks();
  headerList.path = '/candidates?stage=OFFER';
});

describe('the candidates layout gate [VIS-02, D63]', () => {
  it.each([
    [
      'Finance without any candidate grant',
      ['vacancy.read'] as PermissionCode[],
    ],
    ['a caller without grants', [] as PermissionCode[]],
  ])('answers 404 to %s', async (_label, granted) => {
    caller(granted);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      'not-found',
    );
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('sends a read withheld until aal2 to the 2FA step-up with the canonical next', async () => {
    headerList.path = '/candidates?q=secret.person&cursor=c&stage=OFFER#frag';
    caller([], ['candidate.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      `redirect:/mfa/verify?next=${encode('/candidates?stage=OFFER')}`,
    );
  });

  it.each([
    '//evil.example',
    'https://evil.example/candidates',
    '/login?next=/candidates',
    null,
  ])('falls back to the bare step-up for the address %j', async (path) => {
    headerList.path = path;
    caller([], ['candidate.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      /^redirect:\/mfa\/verify$/,
    );
  });

  it('keeps a non-candidate-list address untouched in the step-up', async () => {
    headerList.path = '/candidates/abc?q=1';
    caller([], ['candidate.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      `redirect:/mfa/verify?next=${encode('/candidates/abc?q=1')}`,
    );
  });

  it('lets a caller with the grant through with only the list namespaces', async () => {
    caller(['candidate.read']);
    const element = (await CandidatesLayout({ children: 'page' })) as {
      props: { messages: Record<string, unknown>; children: string };
    };
    expect(Object.keys(element.props.messages).sort()).toEqual([
      'applications',
      'candidates',
      'common',
      'errors',
      'form',
      'states',
      'vacancies',
    ]);
    expect(Object.keys(element.props.messages.vacancies as object)).toEqual([
      'urgent',
      'urgentClosed',
      'fromBot',
    ]);
    expect(element.props.children).toBe('page');
    expect(nav.notFound).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('is not satisfied by a vacancy grant', async () => {
    caller(['vacancy.read'], ['vacancy.read']);
    await expect(CandidatesLayout({ children: null })).rejects.toThrow(
      'not-found',
    );
  });
});
