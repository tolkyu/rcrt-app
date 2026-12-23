import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthClient } from '@/server/auth/client';
import { createAuthCookieStore } from '@/server/auth/cookies';
import { logger } from '@/server/observability/logger';

const FACTOR = '1692ead0-7054-4a51-8809-4e9a126e4800';

type Reply = () => Response | Promise<Response>;

const json =
  (status: number, body: object, headers?: Record<string, string>): Reply =>
  () =>
    Response.json(body, { status, ...(headers ? { headers } : {}) });
const problem = (status: number, code: string): Reply =>
  json(
    status,
    { code, message: 'fixture' },
    { 'x-supabase-api-version': '2024-01-01' },
  );
const offline: Reply = () => Promise.reject(new TypeError('fetch failed'));
const gateway =
  (status: number): Reply =>
  () =>
    new Response('<html></html>', { status });

const session = {
  access_token: 'fixture-access',
  refresh_token: 'fixture-refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: FACTOR, factors: [] },
};

function client(routes: Record<string, Reply>, signedIn = true) {
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'fixture-publishable');
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname.split('/').at(-1)!;
    const reply = routes[path];
    if (!reply) throw new Error(`Unexpected Auth request: ${path}`);
    return reply();
  });
  vi.stubGlobal('fetch', fetchMock);
  const headers = new Headers(
    signedIn
      ? {
          cookie: `sb-127-auth-token=${encodeURIComponent(JSON.stringify(session))}`,
        }
      : {},
  );
  return createAuthClient(
    createAuthCookieStore(headers, 'https://hiring.fixture.test'),
  );
}

const challenged = json(200, {
  id: 'challenge',
  type: 'totp',
  expires_at: session.expires_at,
});

const failures: [string, Reply, string][] = [
  ['wrong code', problem(422, 'mfa_verification_failed'), 'code_rejected'],
  [
    'wrong code, unversioned reply',
    json(422, { code: 422, error_code: 'mfa_verification_failed' }),
    'code_rejected',
  ],
  ['hook refusal', problem(422, 'mfa_verification_rejected'), 'code_rejected'],
  ['rate limit', problem(429, 'over_request_rate_limit'), 'rate_limited'],
  ['gateway 429', json(429, { message: 'slow down' }), 'rate_limited'],
  ['500', problem(500, 'unexpected_failure'), 'unavailable'],
  ['502 without JSON', gateway(502), 'unavailable'],
  ['503', json(503, { message: 'down' }), 'unavailable'],
  ['504', problem(504, 'request_timeout'), 'unavailable'],
  ['network failure', offline, 'unavailable'],
  ['challenge expired', problem(422, 'mfa_challenge_expired'), 'unavailable'],
  ['address mismatch', problem(422, 'mfa_ip_address_mismatch'), 'unavailable'],
  ['unknown refusal', problem(422, 'something_new'), 'unavailable'],
  ['ended session', problem(403, 'session_not_found'), 'session_lost'],
  ['rejected token', problem(403, 'bad_jwt'), 'session_lost'],
  ['banned user', problem(403, 'user_banned'), 'session_lost'],
  ['deleted factor', problem(404, 'mfa_factor_not_found'), 'factor_missing'],
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Auth failures are told apart from a wrong TOTP [D22, D63]', () => {
  it.each(failures)('verify step: %s', async (_name, reply, failure) => {
    const auth = client({ challenge: challenged, verify: reply });
    expect(await auth.verifyTotp(FACTOR, '000000')).toEqual({
      ok: false,
      failure,
    });
  });

  it.each(failures)('challenge step: %s', async (_name, reply, failure) => {
    const auth = client({ challenge: reply });
    expect(await auth.verifyTotp(FACTOR, '000000')).toEqual({
      ok: false,
      failure,
    });
  });

  it.each(failures)('factor listing: %s', async (_name, reply, failure) => {
    const auth = client({ user: reply });
    expect(await auth.listTotpFactors()).toEqual({ ok: false, failure });
  });

  it.each(failures)('enrolment: %s', async (_name, reply, failure) => {
    const auth = client({ factors: reply });
    expect(await auth.enrollTotp('TOTP fixture')).toEqual({
      ok: false,
      failure,
    });
  });

  it('reports a missing session cookie as a lost session', async () => {
    const auth = client({}, false);
    expect(await auth.listTotpFactors()).toEqual({
      ok: false,
      failure: 'session_lost',
    });
  });

  it('logs an unavailable Auth server with only the status and code', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const auth = client({
      challenge: challenged,
      verify: problem(500, 'unexpected_failure'),
    });
    await auth.verifyTotp(FACTOR, '480215');
    expect(warn.mock.calls).toEqual([
      [{ status: 500, code: undefined }, 'auth provider unavailable'],
    ]);
    warn.mockClear();
    await client({ user: problem(422, 'something_new') }).listTotpFactors();
    expect(warn.mock.calls).toEqual([
      [{ status: 422, code: 'something_new' }, 'auth provider unavailable'],
    ]);
  });

  it('logs nothing for a rejected code', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const auth = client({
      challenge: challenged,
      verify: problem(422, 'mfa_verification_failed'),
    });
    await auth.verifyTotp(FACTOR, '000000');
    expect(warn).not.toHaveBeenCalled();
  });

  const accepted = json(200, { ...session, access_token: 'fixture-aal2' });
  const counted = (replies: Reply[]) => vi.fn<Reply>(() => replies.shift()!());

  it.each([
    ['500', problem(500, 'unexpected_failure'), 500],
    ['network failure', offline, 0],
  ])('repeats a challenge once after a %s', async (_name, broken, status) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const challenge = counted([broken, challenged]);
    const verify = counted([accepted]);
    const auth = client({ challenge, verify });
    expect(await auth.verifyTotp(FACTOR, '123456')).toEqual({
      ok: true,
      value: { accessToken: 'fixture-aal2' },
    });
    expect(challenge).toHaveBeenCalledTimes(2);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls).toEqual([[{ status }, 'auth challenge retried']]);
  });

  it('limits the time of every Auth request', async () => {
    const auth = client({ challenge: challenged, verify: accepted });
    const limit = vi.spyOn(AbortSignal, 'timeout');
    await auth.verifyTotp(FACTOR, '123456');
    const signals = vi.mocked(fetch).mock.calls.map(([, init]) => init?.signal);
    expect(signals).toEqual(limit.mock.results.map(({ value }) => value));
    expect(limit.mock.calls).toEqual([[10_000], [10_000]]);
  });

  it('stops after the second failed challenge and never sends the code', async () => {
    const challenge = counted([
      problem(500, 'unexpected_failure'),
      problem(500, 'unexpected_failure'),
    ]);
    const verify = counted([]);
    const auth = client({ challenge, verify });
    expect(await auth.verifyTotp(FACTOR, '123456')).toEqual({
      ok: false,
      failure: 'unavailable',
    });
    expect(challenge).toHaveBeenCalledTimes(2);
    expect(verify).not.toHaveBeenCalled();
  });

  it.each([
    [
      'refused challenge',
      { challenge: problem(429, 'over_request_rate_limit') },
    ],
    [
      'broken code check',
      { challenge: challenged, verify: problem(500, 'unexpected_failure') },
    ],
  ])('does not repeat a %s', async (_name, routes: Record<string, Reply>) => {
    const spies = Object.fromEntries(
      Object.entries(routes).map(([path, reply]) => [path, vi.fn(reply)]),
    );
    await client(spies).verifyTotp(FACTOR, '123456');
    for (const spy of Object.values(spies))
      expect(spy).toHaveBeenCalledTimes(1);
  });

  it('returns the raised access token after an accepted code', async () => {
    const auth = client({
      challenge: challenged,
      verify: json(200, { ...session, access_token: 'fixture-aal2' }),
    });
    expect(await auth.verifyTotp(FACTOR, '123456')).toEqual({
      ok: true,
      value: { accessToken: 'fixture-aal2' },
    });
  });
});
