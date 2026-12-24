import { z } from 'zod';
import { buildAuthContext, type AuthContext } from '../authz/context';
import type { UserId } from '../authz/types';
import type { DbExecutor } from '../db';
import type { Clock } from '../domain/clock';
import { UnauthenticatedError } from '../http/errors';
import { writeAudit } from '../audit';
import { evaluateSession } from '../auth/session-policy';
import { endAuthSessions, endUserSession } from '../repositories/auth';
import { findPrincipal } from '../repositories/principal';
import type { IdentityVerifier, VerifiedIdentity } from './identity';

export interface RequestMeta {
  readonly requestId: string;
  readonly ip: string | null;
  readonly userAgent: string | null;
  readonly mutationId: string | null;
  readonly background?: boolean;
}

export interface RequestContext extends RequestMeta {
  readonly identity: VerifiedIdentity;
  readonly auth: AuthContext;
  readonly db: DbExecutor;
  readonly clock: Clock;
  readonly lettersDue?: (deliveryIds: readonly string[]) => void;
}

export interface SystemContext extends Omit<
  RequestContext,
  'auth' | 'identity'
> {
  readonly auth: null;
}

export type WriteContext = RequestContext | SystemContext;

export interface ContextDependencies {
  readonly db: () => DbExecutor;
  readonly clock: Clock;
  readonly verifyIdentity?: IdentityVerifier;
}

const uuid = z.uuid();

function anonymousMeta(): RequestMeta {
  return {
    requestId: crypto.randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

const ipSchema = z.union([z.ipv4(), z.ipv6()]);

export function clientIp(
  headers: Headers,
  onVercel = process.env.VERCEL === '1' &&
    (process.env.VERCEL_ENV === 'production' ||
      process.env.VERCEL_ENV === 'preview'),
): string | null {
  if (!onVercel) return null;
  const ip = headers.get('x-vercel-forwarded-for')?.trim();
  return ip && ipSchema.safeParse(ip).success ? ip : null;
}

export function requestMeta(headers: Headers): RequestMeta {
  const mutationId = headers.get('x-mutation-id');
  return {
    requestId: crypto.randomUUID(),
    ip: clientIp(headers),
    userAgent: headers.get('user-agent')?.slice(0, 512) || null,
    mutationId:
      mutationId && uuid.safeParse(mutationId).success ? mutationId : null,
    background: headers.get('x-activity')?.toLowerCase() === 'background',
  };
}

export interface LoadAuthOptions {
  readonly requireAppSession?: boolean;
  readonly meta?: RequestMeta;
}

export async function loadAuthContext(
  db: DbExecutor,
  identity: VerifiedIdentity,
  clock: Clock,
  options: LoadAuthOptions = {},
): Promise<AuthContext> {
  const now = clock.now();
  const requireAppSession = options.requireAppSession !== false;
  const meta = options.meta ?? anonymousMeta();
  const principal = await findPrincipal(db, identity, now, {
    touch: requireAppSession && meta.background !== true,
  });
  if (!principal) throw new UnauthenticatedError('UNAUTHENTICATED');
  if (!principal.authSession) throw new UnauthenticatedError('SESSION_EXPIRED');
  if (!principal.isActive) throw new UnauthenticatedError('USER_DEACTIVATED');
  if (requireAppSession) {
    const session = principal.appSession;
    if (!session || session.ended)
      throw new UnauthenticatedError('SESSION_EXPIRED');
    const verdict = evaluateSession(
      {
        startedAt: principal.authSession.createdAt ?? session.startedAt,
        lastSeenAt: session.lastSeenAt,
      },
      now,
    );
    if (verdict.state === 'EXPIRED') {
      await db.transaction(async (tx) => {
        await endAuthSessions(tx, identity.authUserId, {
          only: identity.sessionId,
        });
        if (await endUserSession(tx, identity.sessionId, verdict.reason, now))
          await writeAudit(
            tx,
            { ...meta, auth: null, db: tx, clock },
            {
              action: 'auth.session_revoked',
              entityType: 'user',
              entityId: principal.userId,
              details: { reason: verdict.reason },
            },
          );
      });
      throw new UnauthenticatedError('SESSION_EXPIRED');
    }
  }
  const aal2 =
    identity.aal === 'aal2' &&
    Boolean(principal.appSession?.mfaVerifiedAt) &&
    principal.appSession?.ended === false &&
    !principal.mfaLocked;
  return buildAuthContext({
    userId: principal.userId as UserId,
    roles: principal.roles,
    aal: aal2 ? 'aal2' : 'aal1',
    timezone: principal.timezone,
  });
}

export async function resolveRequestContext(
  deps: ContextDependencies,
  headers: Headers,
  meta: RequestMeta = requestMeta(headers),
): Promise<RequestContext> {
  const identity = deps.verifyIdentity
    ? await deps.verifyIdentity(headers)
    : null;
  if (!identity) throw new UnauthenticatedError('UNAUTHENTICATED');
  const db = deps.db();
  const auth = await loadAuthContext(db, identity, deps.clock, { meta });
  return { ...meta, identity, auth, db, clock: deps.clock };
}
