import { normalizeFullName } from '@/lib/profile-name';
import { writeAudit } from '@/server/audit';
import {
  grantedInvitePairs,
  withinPairs,
  type InvitePair,
} from '@/server/authz/invite-scope';
import { normalizeEmail } from '@/server/auth/email';
import { INVITE_TTL_MS, generateInviteToken } from '@/server/auth/invite-token';
import type { RequestContext } from '@/server/context/request-context';
import type { DbExecutor } from '@/server/db';
import { pgErrorInfo } from '@/server/db/errors';
import { appendEvent, USER_SUBJECT } from '@/server/events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
  type DomainError,
} from '@/server/http/errors';
import { uuidOf } from '@/server/http/params';
import {
  findUserByEmail,
  findUserById,
  insertInvite,
  insertInvitedUser,
  insertUserRoles,
  listCurrentRoles,
  lockPendingInvite,
  lockUser,
  revokePendingInvites,
  rotatePendingInvite,
} from '@/server/repositories/auth';
import {
  delegatedSendUsage,
  findLatestInvite,
  listOwnInvites,
  type OwnInviteRow,
} from '@/server/repositories/invite-delegation';
import type { OwnInvitePage, OwnInviteQuery } from '@/lib/schemas/invite';
import { ownInviteQuerySchema } from '@/lib/schemas/invite';
import type { AuthDependencies } from './deps';
import { roleSetIsValid, sendInviteEmail } from './invite';
import { currentInviterPairs } from './inviter-right';

export const DELEGATED_SEND_LIMIT = 20;
const DAY_MS = 86_400_000;
type Operation = 'create' | 'resend' | 'revoke' | 'reinvite';
type RefusalReason =
  | 'NO_RIGHT'
  | 'OUT_OF_SCOPE'
  | 'NOT_OWN'
  | 'BEYOND_SCOPE'
  | 'REVOKED_BY_ADMIN'
  | 'EMAIL_TAKEN'
  | 'LIMIT';

class Refusal {
  constructor(
    readonly reason: RefusalReason,
    readonly error: DomainError,
  ) {}
}

const emailUnavailable = () => new ConflictError('INVITE_EMAIL_UNAVAILABLE');

function auditRefusal(
  tx: DbExecutor,
  ctx: RequestContext,
  operation: Operation,
  targetId: string | null,
  reason: RefusalReason,
) {
  return writeAudit(
    tx,
    { ...ctx, db: tx },
    {
      action: 'user.invite_denied',
      result: 'DENIED',
      entityType: 'user',
      entityId: targetId,
      details: { operation, reason },
    },
  );
}

async function asInviter<T>(
  ctx: RequestContext,
  operation: Operation,
  targetId: string | null,
  work: (tx: DbExecutor, pairs: readonly InvitePair[]) => Promise<T | Refusal>,
): Promise<T> {
  const outcome = await ctx.db.transaction(async (tx) => {
    await lockUser(tx, ctx.auth.userId);
    const pairs = await currentInviterPairs(tx, ctx.auth.userId);
    const result = pairs.length
      ? await work(tx, pairs)
      : new Refusal('NO_RIGHT', new NotFoundError());
    if (result instanceof Refusal)
      await auditRefusal(tx, ctx, operation, targetId, result.reason);
    return result;
  });
  if (outcome instanceof Refusal) throw outcome.error;
  return outcome;
}

async function overLimit(tx: DbExecutor, ctx: RequestContext) {
  const now = ctx.clock.now().getTime();
  const { count, oldest } = await delegatedSendUsage(
    tx,
    ctx.auth.userId,
    new Date(now - DAY_MS),
  );
  if (count < DELEGATED_SEND_LIMIT || !oldest) return null;
  return new Refusal(
    'LIMIT',
    new RateLimitedError(
      Math.max(1, Math.ceil((oldest.getTime() + DAY_MS - now) / 1000)),
    ),
  );
}

async function inviterName(tx: DbExecutor, ctx: RequestContext) {
  return (await findUserById(tx, ctx.auth.userId))?.fullName;
}

export async function createDelegatedInvite(
  deps: AuthDependencies,
  ctx: RequestContext,
  input: {
    email: string;
    fullName: string;
    roles: { role: string; verticalId: string | null }[];
  },
) {
  const email = normalizeEmail(input.email);
  const fullName = normalizeFullName(input.fullName);
  const roles = input.roles.map(({ role, verticalId }) => ({
    role,
    verticalId,
  }));
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const run = () =>
    asInviter(ctx, 'create', null, async (tx, pairs) => {
      if (!withinPairs(roles, pairs))
        return new Refusal('OUT_OF_SCOPE', new ForbiddenError());
      if (!(await roleSetIsValid(tx, roles)))
        throw new ValidationError([
          { path: 'body.roles', code: 'invalid_roles' },
        ]);
      const limited = await overLimit(tx, ctx);
      if (limited) return limited;
      const existing = await findUserByEmail(tx, email);
      if (existing) {
        const latest = await findLatestInvite(tx, existing.id);
        if (latest?.delegated && latest.invitedBy === ctx.auth.userId)
          throw new ConflictError('INVITE_OWN', [], { userId: existing.id });
        return new Refusal('EMAIL_TAKEN', emailUnavailable());
      }
      const userId = await insertInvitedUser(tx, {
        email,
        fullName,
        createdBy: ctx.auth.userId,
        now,
      });
      await insertUserRoles(tx, userId, roles, ctx.auth.userId, now);
      const inviteId = await insertInvite(tx, {
        userId,
        tokenHash: hash,
        roles,
        invitedBy: ctx.auth.userId,
        delegated: true,
        sentAt: now,
        expiresAt,
      });
      const write = { ...ctx, db: tx };
      await appendEvent(tx, write, {
        type: 'user.invited',
        subjectType: USER_SUBJECT,
        subjectId: userId,
        payload: { inviteId, roles },
        pii: { email, fullName },
      });
      await writeAudit(tx, write, {
        action: 'user.invited',
        entityType: 'user',
        entityId: userId,
        after: { roles },
        details: { inviteId, delegated: true },
      });
      return { userId, inviteId, by: await inviterName(tx, ctx) };
    });
  let created: Awaited<ReturnType<typeof run>>;
  try {
    created = await run();
  } catch (error) {
    const pg = pgErrorInfo(error);
    if (pg?.sqlState !== '23505' || pg.constraint !== 'app_user_email_uq')
      throw error;
    await auditRefusal(ctx.db, ctx, 'create', null, 'EMAIL_TAKEN');
    throw emailUnavailable();
  }
  const delivered = await sendInviteEmail(
    deps,
    { email, fullName },
    token,
    expiresAt,
    created.by,
  );
  return {
    userId: created.userId,
    inviteId: created.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
  };
}

async function findOwnInvitee(
  tx: DbExecutor,
  ctx: RequestContext,
  userId: string,
) {
  await lockPendingInvite(tx, userId);
  const user = await lockUser(tx, userId);
  const latest = user ? await findLatestInvite(tx, userId) : null;
  if (!user || !latest?.delegated || latest.invitedBy !== ctx.auth.userId)
    return new Refusal('NOT_OWN', new NotFoundError());
  return { user, latest };
}

async function manageableRoles(
  tx: DbExecutor,
  userId: string,
  pairs: readonly InvitePair[],
) {
  const roles = (await listCurrentRoles(tx, userId)).map(
    ({ role, verticalId }) => ({ role, verticalId }),
  );
  return withinPairs(roles, pairs)
    ? roles
    : new Refusal('BEYOND_SCOPE', new ForbiddenError());
}

function targetOf(rawUserId: string) {
  const userId = uuidOf(rawUserId);
  if (!userId) throw new NotFoundError();
  return userId;
}

export async function resendDelegatedInvite(
  deps: AuthDependencies,
  ctx: RequestContext,
  rawUserId: string,
) {
  const userId = targetOf(rawUserId);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const result = await asInviter(ctx, 'resend', userId, async (tx, pairs) => {
    const own = await findOwnInvitee(tx, ctx, userId);
    if (own instanceof Refusal) return own;
    if (own.latest.status !== 'PENDING' || own.user.activatedAt)
      throw new ConflictError('INVITE_NOT_PENDING');
    const roles = await manageableRoles(tx, userId, pairs);
    if (roles instanceof Refusal) return roles;
    const limited = await overLimit(tx, ctx);
    if (limited) return limited;
    const rotated = await rotatePendingInvite(tx, {
      userId,
      tokenHash: hash,
      sentAt: now,
      expiresAt,
    });
    if (!rotated) throw new ConflictError('INVITE_NOT_PENDING');
    const write = { ...ctx, db: tx };
    await appendEvent(tx, write, {
      type: 'user.invite_resent',
      subjectType: USER_SUBJECT,
      subjectId: userId,
      payload: { inviteId: rotated.id },
    });
    await writeAudit(tx, write, {
      action: 'user.invite_resent',
      entityType: 'user',
      entityId: userId,
      details: {
        inviteId: rotated.id,
        resendCount: rotated.resendCount,
        delegated: true,
      },
    });
    return {
      inviteId: rotated.id,
      user: own.user,
      by: await inviterName(tx, ctx),
    };
  });
  const delivered = await sendInviteEmail(
    deps,
    result.user,
    token,
    expiresAt,
    result.by,
  );
  return {
    inviteId: result.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
  };
}

export async function revokeDelegatedInvite(
  ctx: RequestContext,
  rawUserId: string,
) {
  const userId = targetOf(rawUserId);
  const now = ctx.clock.now();
  const inviteId = await asInviter(ctx, 'revoke', userId, async (tx, pairs) => {
    const own = await findOwnInvitee(tx, ctx, userId);
    if (own instanceof Refusal) return own;
    if (own.latest.status !== 'PENDING' || own.user.activatedAt)
      throw new ConflictError('INVITE_NOT_PENDING');
    const roles = await manageableRoles(tx, userId, pairs);
    if (roles instanceof Refusal) return roles;
    const [revoked] = await revokePendingInvites(
      tx,
      userId,
      ctx.auth.userId,
      now,
      { activeInviteeOnly: true },
    );
    if (!revoked) throw new ConflictError('INVITE_NOT_PENDING');
    const write = { ...ctx, db: tx };
    await appendEvent(tx, write, {
      type: 'user.invite_revoked',
      subjectType: USER_SUBJECT,
      subjectId: userId,
      payload: { inviteId: revoked.id },
    });
    await writeAudit(tx, write, {
      action: 'user.invite_revoked',
      entityType: 'user',
      entityId: userId,
      details: { inviteId: revoked.id, delegated: true },
    });
    return revoked.id;
  });
  return { inviteId, revokedAt: now.toISOString() };
}

export async function reinviteDelegated(
  deps: AuthDependencies,
  ctx: RequestContext,
  rawUserId: string,
) {
  const userId = targetOf(rawUserId);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const result = await asInviter(ctx, 'reinvite', userId, async (tx, pairs) => {
    const own = await findOwnInvitee(tx, ctx, userId);
    if (own instanceof Refusal) return own;
    if (own.user.activatedAt || !own.user.isActive)
      throw new ConflictError('USER_EXISTS');
    if (own.latest.status === 'PENDING')
      throw new ConflictError('INVITE_ALREADY_PENDING');
    if (own.latest.status !== 'REVOKED')
      throw new ConflictError('INVITE_NOT_REVOKED');
    if (own.latest.revokedBy !== ctx.auth.userId)
      return new Refusal('REVOKED_BY_ADMIN', new ForbiddenError());
    const roles = await manageableRoles(tx, userId, pairs);
    if (roles instanceof Refusal) return roles;
    const limited = await overLimit(tx, ctx);
    if (limited) return limited;
    const inviteId = await insertInvite(tx, {
      userId,
      tokenHash: hash,
      roles,
      invitedBy: ctx.auth.userId,
      delegated: true,
      sentAt: now,
      expiresAt,
    });
    const write = { ...ctx, db: tx };
    await appendEvent(tx, write, {
      type: 'user.reinvited',
      subjectType: USER_SUBJECT,
      subjectId: userId,
      payload: { inviteId, roles },
    });
    await writeAudit(tx, write, {
      action: 'user.reinvited',
      entityType: 'user',
      entityId: userId,
      after: { roles },
      details: { inviteId, delegated: true },
    });
    return { inviteId, user: own.user, by: await inviterName(tx, ctx) };
  });
  const delivered = await sendInviteEmail(
    deps,
    result.user,
    token,
    expiresAt,
    result.by,
  );
  return {
    inviteId: result.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
  };
}

function ownInviteItem(
  row: OwnInviteRow,
  pairs: readonly InvitePair[],
  inviterId: string,
  now: Date,
): OwnInvitePage['items'][number] {
  const status =
    row.status === 'PENDING'
      ? row.expiresAt > now
        ? 'INVITED'
        : 'INVITE_EXPIRED'
      : row.status;
  const manageable = row.open && withinPairs(row.currentRoles, pairs);
  const pending = manageable && row.status === 'PENDING';
  const reinvite =
    manageable && row.status === 'REVOKED' && row.revokedBy === inviterId;
  return {
    userId: row.userId,
    fullName: row.fullName,
    email: row.email,
    status,
    roles: row.sentRoles.map(({ role, verticalId }) => ({
      role,
      vertical:
        verticalId && row.verticalNames[verticalId]
          ? { id: verticalId, name: row.verticalNames[verticalId] }
          : null,
    })),
    sentAt: row.sentAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    actions: { resend: pending, revoke: pending, reinvite },
    managedByAdmin: status !== 'ACCEPTED' && !pending && !reinvite,
  };
}

export async function listOwnInvitePage(
  ctx: RequestContext,
  input: OwnInviteQuery,
): Promise<OwnInvitePage> {
  const { cursor, limit } = ownInviteQuerySchema.parse(input);
  const rows = await listOwnInvites(
    ctx.db,
    ctx.auth.userId,
    cursor ?? null,
    limit,
  );
  const page = rows.slice(0, limit);
  const pairs = grantedInvitePairs(ctx.auth);
  const now = ctx.clock.now();
  return {
    items: page.map((row) => ownInviteItem(row, pairs, ctx.auth.userId, now)),
    nextCursor: rows.length > limit ? (page.at(-1)?.inviteId ?? null) : null,
  };
}
