import { afterAll, describe, expect, it, vi } from 'vitest';
import { POST as mark } from '@/app/api/v1/bonus/parts/mark-paid/route';
import { POST as undo } from '@/app/api/v1/bonus/parts/undo-paid/route';
import type { AuthContext } from '@/server/authz/context';
import { contextFor, GAMBLING, roleContext } from '../authz/fixtures';

const session = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/observability/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn() },
  describeError: () => ({ name: 'redacted' }),
}));
vi.mock('@/server/context/request-context', async (original) => ({
  ...(await original<object>()),
  resolveRequestContext: () =>
    Promise.resolve({ auth: session.auth as AuthContext }),
}));
const origin = 'http://localhost:3000';
vi.stubEnv('APP_URL', origin);
afterAll(() => vi.unstubAllEnvs());
async function post(
  handler: typeof mark,
  auth: AuthContext,
  key: string | null = '11111111-1111-4111-8111-111111111111',
) {
  session.auth = auth;
  const response = await handler(
    new Request(`${origin}/api/v1/bonus/parts/mark-paid`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        'x-csrf-protection': '1',
        ...(key && { 'idempotency-key': key }),
      },
      body: JSON.stringify({ partIds: ['bad'] }),
    }),
    { params: Promise.resolve({}) },
  );
  return { status: response.status, body: await response.json() };
}
describe.each([
  ['mark', mark],
  ['undo', undo],
] as const)('%s payout route', (_name, handler) => {
  it.each([
    'RECRUITER',
    'HEAD_RECRUITER',
    'HR',
    'HEAD_HR',
    'TEAM_LEAD',
  ] as const)('denies %s before disclosing field errors', async (role) => {
    const answer = await post(handler, roleContext(role));
    expect(answer.status).toBe(
      role === 'RECRUITER' || role === 'HEAD_RECRUITER' ? 403 : 404,
    );
    expect(answer.body).not.toHaveProperty('errors');
  });
  it.each(['ADMIN', 'FINANCE'] as const)(
    'requires step-up for %s',
    async (role) => {
      expect(await post(handler, roleContext(role, 'aal1'))).toMatchObject({
        status: 401,
        body: { code: 'MFA_REQUIRED' },
      });
    },
  );
  it('requires step-up even with a secondary non-MFA bonus grant', async () => {
    expect(
      await post(
        handler,
        contextFor(
          [
            { role: 'ADMIN', verticalId: null },
            { role: 'RECRUITER', verticalId: GAMBLING },
          ],
          'aal1',
        ),
      ),
    ).toMatchObject({ status: 401, body: { code: 'MFA_REQUIRED' } });
  });
  it('validates the body for an authorized Finance user', async () => {
    expect(await post(handler, roleContext('FINANCE'))).toMatchObject({
      status: 400,
      body: { code: 'VALIDATION_FAILED' },
    });
  });
  it('requires an idempotency key', async () => {
    expect(await post(handler, roleContext('ADMIN'), null)).toMatchObject({
      status: 400,
      body: { errors: [{ path: 'header.Idempotency-Key' }] },
    });
  });
});
