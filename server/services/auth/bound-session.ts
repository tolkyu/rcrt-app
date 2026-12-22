import type { AuthClient } from '@/server/auth/client';
import type { AuthCookieStore } from '@/server/auth/cookies';
import type { RequestContext } from '@/server/context/request-context';
import { UnauthenticatedError } from '@/server/http/errors';
import type { AuthDependencies } from './deps';

export async function boundSession(
  deps: AuthDependencies,
  ctx: RequestContext,
  cookies: AuthCookieStore,
): Promise<{ client: AuthClient; accessToken: string }> {
  const client = deps.createClient(cookies);
  try {
    const token = await client.currentAccessToken();
    const identity = token
      ? await deps.verifyIdentity(
          new Headers({ authorization: `Bearer ${token}` }),
        )
      : null;
    if (
      !token ||
      !identity ||
      identity.authUserId !== ctx.identity.authUserId ||
      identity.sessionId !== ctx.identity.sessionId ||
      identity.aal !== ctx.identity.aal
    )
      throw new UnauthenticatedError();
    return { client, accessToken: token };
  } catch {
    cookies.discard();
    throw new UnauthenticatedError();
  }
}
