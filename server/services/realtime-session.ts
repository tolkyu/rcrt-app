import { decodeJwt } from 'jose';
import type { RealtimeSession } from '@/lib/schemas/realtime';
import type { AuthCookieStore } from '@/server/auth/cookies';
import { supabaseAuthConfig } from '@/server/auth/config';
import type { RequestContext } from '@/server/context/request-context';
import { UnauthenticatedError } from '@/server/http/errors';
import { listRealtimeVerticalIds } from '@/server/repositories/realtime-topic';
import { AUTH_LIMITS, consumeRateLimit } from '@/server/security/rate-limit';
import { boundSession } from './auth/bound-session';
import type { AuthDependencies } from './auth/deps';

export async function issueRealtimeSession(
  deps: AuthDependencies,
  ctx: RequestContext,
  cookies: AuthCookieStore,
): Promise<RealtimeSession> {
  const { accessToken } = await boundSession(deps, ctx, cookies);
  await consumeRateLimit(ctx.db, ctx.clock.now(), deps.rateLimitSecret(), [
    {
      namespace: 'auth:realtime:session',
      value: ctx.auth.userId,
      limit: AUTH_LIMITS.realtimeSessionPerUser,
    },
  ]);
  const { exp } = decodeJwt(accessToken);
  if (typeof exp !== 'number') throw new UnauthenticatedError();
  const verticalIds = await listRealtimeVerticalIds(
    ctx.db,
    ctx.auth.userId,
    ctx.identity.aal === 'aal2',
  );
  const { url, publishableKey } = supabaseAuthConfig();
  return {
    url,
    publishableKey,
    accessToken,
    expiresAt: new Date(exp * 1000).toISOString(),
    topics:
      verticalIds.length === 0
        ? []
        : [
            `user:${ctx.auth.userId}`,
            ...verticalIds.map((id) => `vertical:${id}`),
          ],
  };
}
