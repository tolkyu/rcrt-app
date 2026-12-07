import 'server-only';
import { redirect } from 'next/navigation';
import { getRequestContext } from '@/server/context/app';
import type { RequestContext } from '@/server/context/request-context';
import { UnauthenticatedError } from '@/server/http/errors';
import { safeReturnPath } from './safe-redirect';

export interface PageGuardOptions {
  readonly next?: string;
  readonly privileged?: boolean;
  readonly allowMfaPending?: boolean;
}

function loginUrl(next: string | undefined, reason?: string) {
  const params = new URLSearchParams();
  const path = safeReturnPath(next, '');
  if (path) params.set('next', path);
  if (reason) params.set('reason', reason);
  const query = params.toString();
  return query ? `/login?${query}` : '/login';
}

export async function requirePageSession(
  options: PageGuardOptions = {},
): Promise<RequestContext> {
  let ctx: RequestContext;
  try {
    ctx = await getRequestContext();
  } catch (error) {
    if (!(error instanceof UnauthenticatedError)) throw error;
    if (error.code === 'SESSION_EXPIRED') redirect('/session-expired');
    if (error.code === 'USER_DEACTIVATED')
      redirect(loginUrl(undefined, 'deactivated'));
    redirect(loginUrl(options.next));
  }
  const pending = ctx.auth.mfaRequired && !options.allowMfaPending;
  if (pending && (options.privileged || ctx.auth.grants.size === 0)) {
    const next = safeReturnPath(options.next, '');
    redirect(
      next ? `/mfa/verify?next=${encodeURIComponent(next)}` : '/mfa/verify',
    );
  }
  return ctx;
}
