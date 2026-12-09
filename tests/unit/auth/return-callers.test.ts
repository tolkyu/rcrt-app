import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberNextPath, takeNextPath } from '@/components/auth/next-path';
import { middleware } from '@/middleware';
import { requirePageSession } from '@/server/auth/page-guard';
import { safeNextPath, safeReturnPath } from '@/server/auth/safe-redirect';
import { UnauthenticatedError } from '@/server/http/errors';
import { postSignInPath } from '@/server/services/auth/session';
import type { AuthContext } from '@/server/authz/context';

const { context, redirects, status } = vi.hoisted(() => ({
  context: vi.fn(),
  redirects: [] as string[],
  status: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: (target: string) => {
    redirects.push(target);
    throw new Error('redirected');
  },
}));
vi.mock('@/server/context/app', () => ({ getRequestContext: context }));
vi.mock('@/server/services/auth/app', () => ({ authDependencies: {} }));
vi.mock('@/server/services/auth/mfa', () => ({ mfaStatus: status }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => () => '' }));
vi.mock('@/server/auth/config', () => ({ googleSignInEnabled: () => false }));
vi.mock('@/components/auth/login-form', () => ({ LoginForm: () => null }));
vi.mock('@/components/auth/mfa-verify-form', () => ({
  MfaVerifyForm: () => null,
}));

const STAGE = 'stage=TL_INTERVIEW';
const CANDIDATES = `/candidates?${STAGE}`;
const SECRET = 'secret.person@example.test';
const encode = encodeURIComponent;

describe('candidate return path at the server caller [CAND-04, ADR-021 B-6]', () => {
  it.each([
    [`/candidates?q=${SECRET}&${STAGE}#frag`, CANDIDATES],
    [`/candidates/?cursor=sealed&${STAGE}&unknown=1`, CANDIDATES],
    [`/candidates?q=${SECRET}`, '/candidates'],
    ['/x/../candidates?q=1&stage=OFFER', '/candidates?stage=OFFER'],
    ['/candidates/../profile?q=1', '/profile?q=1'],
  ])('reduces the accepted target %#', (value, expected) => {
    expect(safeReturnPath(value, '')).toBe(expected);
    expect(safeReturnPath(value, '/')).toBe(expected);
  });

  it.each([
    '//evil.tld/candidates?q=1',
    'https://evil.tld/candidates',
    '/candidates\\evil',
    '/candidates?q=1\u0000',
    '/login?next=/candidates',
    '/mfa/verify?next=/candidates',
    '/x/..//evil.tld',
    `/candidates?${'a'.repeat(520)}`,
    `/candidates?q=${'a'.repeat(500)}&${STAGE}`,
  ])('keeps rejecting %j and returns the unchanged fallback', (value) => {
    expect(safeNextPath(value, '')).toBe('');
    expect(safeReturnPath(value, '')).toBe('');
    expect(safeReturnPath(value, '/fallback')).toBe('/fallback');
  });

  it('never canonicalizes a fallback or a missing target', () => {
    expect(safeReturnPath(null, '/candidates?q=1')).toBe('/candidates?q=1');
    expect(safeReturnPath('', '/candidates?q=1&stage=OFFER')).toBe(
      '/candidates?q=1&stage=OFFER',
    );
  });

  it('keeps a manually encoded or nested next out of the candidate list', () => {
    const nested = `/login?next=${encode(CANDIDATES)}`;
    expect(safeReturnPath(nested, '')).toBe('');
    expect(safeReturnPath(encode(CANDIDATES), '')).toBe('');
    expect(safeReturnPath(`/%63andidates?q=1&${STAGE}`, '')).toBe(
      `/%63andidates?q=1&${STAGE}`,
    );
    expect(safeReturnPath(`/candidates?next=${encode(CANDIDATES)}`, '')).toBe(
      '/candidates',
    );
  });

  it.each([
    '/profile',
    '/vacancies?status=open&q=keep',
    '/vacancies/00000000-0000-4000-8000-000000000001?tab=team#top',
    `/candidates/00000000-0000-4000-8000-000000000001?q=${SECRET}`,
    '/%2F%2Fevil.tld',
  ])(
    'leaves the non-candidate path %j exactly as safeNextPath accepts it',
    (value) => {
      expect(safeReturnPath(value, '/fallback')).toBe(
        safeNextPath(value, '/fallback'),
      );
    },
  );
});

describe('middleware x-pathname ordering [CAND-04]', () => {
  const pathnameOf = async (target: string, headers?: HeadersInit) => {
    const response = await middleware(
      new NextRequest(`http://localhost:3000${target}`, { headers }),
    );
    return response.headers.get('x-middleware-request-x-pathname');
  };

  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reduces only a validated candidate list target', async () => {
    expect(
      await pathnameOf(`/candidates?q=${SECRET}&cursor=c&${STAGE}#f`),
    ).toBe(CANDIDATES);
    expect(await pathnameOf('/candidates/?q=1')).toBe('/candidates');
    expect(await pathnameOf('/x/../candidates?q=1&stage=OFFER')).toBe(
      '/candidates?stage=OFFER',
    );
  });

  it('overwrites a client-sent x-pathname', async () => {
    expect(
      await pathnameOf('/candidates?q=1', { 'x-pathname': '/evil?q=2' }),
    ).toBe('/candidates');
    expect(await pathnameOf('/profile', { 'x-pathname': '/evil' })).toBe(
      '/profile',
    );
  });

  it.each([
    '/profile',
    '/vacancies?status=open&q=keep',
    '/vacancies/00000000-0000-4000-8000-000000000001/edit?tab=team',
    `/candidates/00000000-0000-4000-8000-000000000001?q=${SECRET}`,
    '/login?next=%2Fcandidates%3Fq%3D1',
    '/mfa/verify?next=%2Fcandidates',
  ])('keeps %j byte for byte', async (target) => {
    expect(await pathnameOf(target)).toBe(target);
  });

  it('keeps an overlong candidate target unreduced so the page guard rejects it', async () => {
    const target = `/candidates?q=${'a'.repeat(600)}`;
    expect(await pathnameOf(target)).toBe(target);
  });
});

describe('page guard and sign-in pages [CAND-04]', () => {
  beforeEach(() => {
    redirects.length = 0;
    context.mockReset();
    status.mockReset();
  });

  it('puts only the reduced candidate target into the login redirect', async () => {
    context.mockRejectedValue(new UnauthenticatedError());
    await expect(
      requirePageSession({ next: `/candidates?q=${SECRET}&${STAGE}` }),
    ).rejects.toThrow('redirected');
    expect(redirects).toEqual([`/login?next=${encode(CANDIDATES)}`]);
    expect(redirects[0]).not.toContain('secret');
  });

  it('puts only the reduced candidate target into the MFA redirect', async () => {
    context.mockResolvedValue({
      auth: { mfaRequired: true, grants: new Set() },
    });
    await expect(
      requirePageSession({ next: `/candidates?cursor=c&${STAGE}` }),
    ).rejects.toThrow('redirected');
    expect(redirects).toEqual([`/mfa/verify?next=${encode(CANDIDATES)}`]);
  });

  it('drops a rejected next from the login redirect', async () => {
    context.mockRejectedValue(new UnauthenticatedError());
    await expect(
      requirePageSession({ next: '//evil.tld/candidates?q=1' }),
    ).rejects.toThrow('redirected');
    expect(redirects).toEqual(['/login']);
  });

  it('renders the login page with the reduced next only', async () => {
    const { default: LoginPage } = await import('@/app/(auth)/login/page');
    const props = (next: string) =>
      LoginPage({ searchParams: Promise.resolve({ next }) }).then(
        (element) => element.props as { next: string | null },
      );
    expect((await props(`/candidates?q=${SECRET}&${STAGE}`)).next).toBe(
      CANDIDATES,
    );
    expect((await props('/profile?x=1')).next).toBe('/profile?x=1');
    expect((await props('https://evil.tld')).next).toBeNull();
    expect((await props('/login?next=/candidates')).next).toBeNull();
  });

  it('carries the reduced next through MFA verify and enrolment', async () => {
    const { default: VerifyPage } =
      await import('@/app/(auth)/mfa/verify/page');
    context.mockResolvedValue({
      identity: { aal: 'aal1' },
      auth: { mfaRequired: false, grants: new Set(['x']) },
    });
    status.mockResolvedValue({
      factors: [],
      required: true,
      hasOtherGrants: false,
    });
    await expect(
      VerifyPage({
        searchParams: Promise.resolve({
          next: `/candidates?q=${SECRET}&${STAGE}`,
        }),
      }),
    ).rejects.toThrow('redirected');
    expect(redirects).toEqual([`/mfa/setup?next=${encode(CANDIDATES)}`]);
  });
});

describe('post-sign-in redirect [CAND-04]', () => {
  const auth = { mfaRequired: false } as AuthContext;

  it('revalidates the original stored target and returns the reduced list', () => {
    expect(postSignInPath(auth, `/candidates?q=${SECRET}&${STAGE}`)).toBe(
      CANDIDATES,
    );
    expect(postSignInPath(auth, '/profile?x=1')).toBe('/profile?x=1');
    expect(postSignInPath(auth, '//evil.tld')).toBe('/');
    expect(postSignInPath(auth, '/login')).toBe('/');
    expect(postSignInPath(auth, `/candidates?q=${'a'.repeat(600)}`)).toBe('/');
    expect(postSignInPath(auth, null)).toBe('/');
  });

  it('keeps the MFA gate ahead of any next', () => {
    expect(
      postSignInPath({ mfaRequired: true } as AuthContext, CANDIDATES),
    ).toBe('/mfa/verify');
  });
});

describe('client return-path storage [CAND-04]', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  const stored = () => {
    const raw = [...store.values()][0];
    return raw ? (JSON.parse(raw) as { path: string }).path : undefined;
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', storage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reduces an accepted candidate next before storing it', () => {
    rememberNextPath(`/candidates?q=${SECRET}&cursor=c&${STAGE}#f`);
    expect(stored()).toBe(CANDIDATES);
    expect([...store.values()].join()).not.toContain('secret');
  });

  it('stores non-candidate paths unchanged and clears on null', () => {
    rememberNextPath('/vacancies?status=open&q=keep');
    expect(stored()).toBe('/vacancies?status=open&q=keep');
    rememberNextPath(null);
    expect(store.size).toBe(0);
  });

  it('hands an untrusted stored value back in its original form for server validation', () => {
    store.set(
      'hris.auth.next',
      JSON.stringify({
        path: `/candidates?q=${SECRET}&${STAGE}`,
        at: Date.now(),
      }),
    );
    expect(takeNextPath()).toBe(`/candidates?q=${SECRET}&${STAGE}`);
    expect(store.size).toBe(0);
    expect(safeReturnPath(`/candidates?q=${SECRET}&${STAGE}`, '/')).toBe(
      CANDIDATES,
    );
  });

  it('falls back to nothing for expired, malformed or missing storage', () => {
    vi.useFakeTimers();
    store.set(
      'hris.auth.next',
      JSON.stringify({ path: CANDIDATES, at: Date.now() }),
    );
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(takeNextPath()).toBeUndefined();
    store.set('hris.auth.next', '{broken');
    expect(takeNextPath()).toBeUndefined();
    expect(takeNextPath()).toBeUndefined();
  });

  it('does not throw when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => rememberNextPath(CANDIDATES)).not.toThrow();
    expect(takeNextPath()).toBeUndefined();
  });
});
