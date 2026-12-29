import { afterAll, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/v1/bonus/changes/route';
import type { AuthContext } from '@/server/authz/context';
import { contextFor, GAMBLING, roleContext } from '../authz/fixtures';

const session = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/observability/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));
vi.mock('@/server/context/request-context', async (original) => ({
  ...(await original<object>()),
  resolveRequestContext: () =>
    Promise.resolve({ auth: session.auth as AuthContext }),
}));

const ORIGIN = 'http://localhost:3000';
vi.stubEnv('APP_URL', ORIGIN);
afterAll(() => vi.unstubAllEnvs());

async function post(auth: AuthContext) {
  session.auth = auth;
  const response = await POST(
    new Request(`${ORIGIN}/api/v1/bonus/changes`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-csrf-protection': '1',
        'idempotency-key': '11111111-1111-4111-8111-111111111111',
      },
      body: JSON.stringify({
        target: { type: 'POSITION' },
        amountMinor: 'x',
      }),
    }),
    { params: Promise.resolve({}) },
  );
  return { status: response.status, body: (await response.json()) as object };
}

describe('POST /bonus/changes refuses before body details [D302]', () => {
  it.each(['RECRUITER', 'TEAM_LEAD'] as const)(
    'answers %s without a write or request right 403 or 404, without field errors',
    async (role) => {
      const answer = await post(roleContext(role));
      expect(answer.status).toBe(role === 'RECRUITER' ? 403 : 404);
      expect(answer.body).not.toHaveProperty('errors');
    },
  );

  it('validates the body of a Head Recruiter, who may file a request', async () => {
    const answer = await post(roleContext('HEAD_RECRUITER'));
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('asks an Admin with the Head role at aal1 for the second factor', async () => {
    const answer = await post(
      contextFor(
        [
          { role: 'ADMIN', verticalId: null },
          { role: 'HEAD_RECRUITER', verticalId: GAMBLING },
        ],
        'aal1',
      ),
    );
    expect(answer.status).toBe(401);
    expect(answer.body).toMatchObject({ code: 'MFA_REQUIRED' });
  });
});
