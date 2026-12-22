import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { AuthClient } from '../../server/auth/client';
import type { AuthCookieStore } from '../../server/auth/cookies';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import type { AuthDependencies } from '../../server/services/auth/deps';
import { AUTH_LIMITS } from '../../server/security/rate-limit';
import { issueRealtimeSession } from '../../server/services/realtime-session';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';

const SUPABASE_URL = 'https://project.supabase.co';

beforeAll(() => {
  vi.stubEnv('SUPABASE_URL', SUPABASE_URL);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'publishable-key-0123456789');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeCommitted();
});

const segment = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const tokenWith = (claims: object) =>
  `${segment({ alg: 'ES256' })}.${segment(claims)}.signature`;
const EXPIRES = Math.floor(Date.parse('2026-12-22T11:00:00.000Z') / 1000);

function harness(
  ctx: RequestContext,
  token: string | null,
  verified: Partial<RequestContext['identity']> | null = {},
) {
  const discard = vi.fn();
  const cookies = { discard } as unknown as AuthCookieStore;
  const deps = {
    rateLimitSecret: () => 'realtime-session-test-secret-0123456789',
    createClient: () =>
      ({ currentAccessToken: async () => token }) as unknown as AuthClient,
    verifyIdentity: async () =>
      verified === null ? null : { ...ctx.identity, ...verified },
  } as unknown as AuthDependencies;
  return { deps, cookies, discard };
}

async function userWith(role: string, verticalId: string | null) {
  const id = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: `Сесія ${role}`,
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  return id;
}

function as(
  base: RequestContext,
  userId: string,
  role: string,
  verticalId: string | null,
  aal: 'aal1' | 'aal2',
): RequestContext {
  return {
    ...base,
    identity: { ...base.identity, aal },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role, verticalId }],
      aal,
      timezone: 'Europe/Kyiv',
    }),
  };
}

describe('POST /api/v1/auth/realtime service [DG-11, ADR-007]', () => {
  it('hands a recruiter the verified token, its expiry and only the own user and vertical topics', async () => {
    const world = await committedWorld();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    const { deps, cookies } = harness(ctx, tokenWith({ exp: EXPIRES }));
    expect(await issueRealtimeSession(deps, ctx, cookies)).toEqual({
      url: SUPABASE_URL,
      publishableKey: 'publishable-key-0123456789',
      accessToken: tokenWith({ exp: EXPIRES }),
      expiresAt: '2026-12-22T11:00:00.000Z',
      topics: [`user:${world.recruiterId}`, `vertical:${world.verticalId}`],
    });
  });

  it('gives a verified Admin every vertical and an Admin below aal2 nothing', async () => {
    const world = await committedWorld();
    const adminId = await userWith('ADMIN', null);
    const base = contextFor(adminId, world.verticalId);
    const assured = as(base, adminId, 'ADMIN', null, 'aal2');
    const strong = harness(assured, tokenWith({ exp: EXPIRES }));
    const result = await issueRealtimeSession(
      strong.deps,
      assured,
      strong.cookies,
    );
    expect(result.topics).toContain(`vertical:${world.verticalId}`);
    expect(result.topics).toContain(`user:${adminId}`);

    const weak = as(base, adminId, 'ADMIN', null, 'aal1');
    const h = harness(weak, tokenWith({ exp: EXPIRES }));
    expect(
      (await issueRealtimeSession(h.deps, weak, h.cookies)).topics,
    ).toEqual([]);
  });

  it('subscribes a Finance user to nothing', async () => {
    const world = await committedWorld();
    const financeId = await userWith('FINANCE', null);
    const ctx = as(
      contextFor(financeId, world.verticalId),
      financeId,
      'FINANCE',
      null,
      'aal2',
    );
    const h = harness(ctx, tokenWith({ exp: EXPIRES }));
    expect((await issueRealtimeSession(h.deps, ctx, h.cookies)).topics).toEqual(
      [],
    );
  });

  it.each([
    ['no token in the cookies', null, {}],
    ['a token that does not verify', tokenWith({ exp: EXPIRES }), null],
    [
      'a token of another session',
      tokenWith({ exp: EXPIRES }),
      { sessionId: randomUUID() },
    ],
    [
      'a token of another user',
      tokenWith({ exp: EXPIRES }),
      { authUserId: randomUUID() },
    ],
    [
      'a token of another assurance level',
      tokenWith({ exp: EXPIRES }),
      { aal: 'aal2' as const },
    ],
    ['a token without an expiry', tokenWith({}), {}],
  ])('answers 401 for %s', async (_name, token, verified) => {
    const world = await committedWorld();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    const h = harness(ctx, token, verified);
    await expect(
      issueRealtimeSession(h.deps, ctx, h.cookies),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('discards staged cookies when the token fails the principal check', async () => {
    const world = await committedWorld();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    const h = harness(ctx, tokenWith({ exp: EXPIRES }), {
      sessionId: randomUUID(),
    });
    await expect(
      issueRealtimeSession(h.deps, ctx, h.cookies),
    ).rejects.toMatchObject({ status: 401 });
    expect(h.discard).toHaveBeenCalledTimes(1);
  });

  it('answers 429 after the per-user budget and keeps other users unaffected', async () => {
    const world = await committedWorld();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    const h = harness(ctx, tokenWith({ exp: EXPIRES }));
    for (let call = 0; call < AUTH_LIMITS.realtimeSessionPerUser; call++)
      await issueRealtimeSession(h.deps, ctx, h.cookies);
    await expect(
      issueRealtimeSession(h.deps, ctx, h.cookies),
    ).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    const other = contextFor(
      world.headId,
      world.verticalId,
      runtimeDb,
      'HEAD_RECRUITER',
    );
    const o = harness(other, tokenWith({ exp: EXPIRES }));
    await expect(
      issueRealtimeSession(o.deps, other, o.cookies),
    ).resolves.toMatchObject({ expiresAt: '2026-12-22T11:00:00.000Z' });
  });
});
