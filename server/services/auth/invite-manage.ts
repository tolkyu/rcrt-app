import { writeAudit } from '@/server/audit';
import { requirePermission } from '@/server/authz/can';
import { INVITE_TTL_MS, generateInviteToken } from '@/server/auth/invite-token';
import type { RequestContext } from '@/server/context/request-context';
import type { DbExecutor } from '@/server/db';
import {
  changeUserEmailSchema,
  type ChangeUserEmailInput,
} from '@/lib/schemas/user';
import { pgErrorInfo } from '@/server/db/errors';
import { appendEvent, USER_SUBJECT } from '@/server/events';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/server/http/errors';
import { uuidOf } from '@/server/http/params';
import {
  findLatestInviteStatus,
  findUserById,
  insertInvite,
  listCurrentRoles,
  lockUser,
  lockPendingInvite,
  revokePendingInvites,
  rotatePendingInvite,
  updateUserEmail,
} from '@/server/repositories/auth';
import type { AuthDependencies } from './deps';
import { emailTakenBy, rolesAreValid, sendInviteEmail } from './invite';

export interface InviteSent {
  inviteId: string;
  expiresAt: string;
  delivered: boolean;
}

export interface EmailChanged extends InviteSent {
  version: number;
}

function targetUserId(ctx: RequestContext, rawUserId: string): string {
  requirePermission(ctx.auth, 'settings.users.manage');
  const userId = uuidOf(rawUserId);
  if (!userId) throw new NotFoundError();
  return userId;
}

async function currentInviteRoles(db: DbExecutor, userId: string) {
  const roles = (await listCurrentRoles(db, userId)).map(
    ({ role, verticalId }) => ({ role, verticalId }),
  );
  if (!(await rolesAreValid(db, roles)))
    throw new ConflictError('INVITE_ROLES_INVALID');
  return roles;
}

export async function resendInvite(
  deps: AuthDependencies,
  ctx: RequestContext,
  rawUserId: string,
): Promise<InviteSent> {
  const userId = targetUserId(ctx, rawUserId);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const result = await ctx.db.transaction(async (tx) => {
    const rotated = await rotatePendingInvite(tx, {
      userId,
      tokenHash: hash,
      sentAt: now,
      expiresAt,
    });
    const user = await findUserById(tx, userId);
    if (!user) throw new NotFoundError();
    if (!rotated) throw new ConflictError('INVITE_NOT_PENDING');
    await currentInviteRoles(tx, userId);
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
      details: { inviteId: rotated.id, resendCount: rotated.resendCount },
    });
    const inviter = rotated.delegated
      ? await findUserById(tx, rotated.invitedBy)
      : null;
    return { inviteId: rotated.id, user, inviterName: inviter?.fullName };
  });
  const delivered = await sendInviteEmail(
    deps,
    result.user,
    token,
    expiresAt,
    result.inviterName,
  );
  return {
    inviteId: result.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
  };
}

export async function revokeInvite(
  ctx: RequestContext,
  rawUserId: string,
): Promise<{ inviteId: string; revokedAt: string }> {
  const userId = targetUserId(ctx, rawUserId);
  const now = ctx.clock.now();
  const inviteId = await ctx.db.transaction(async (tx) => {
    const [revoked] = await revokePendingInvites(
      tx,
      userId,
      ctx.auth.userId,
      now,
      { activeInviteeOnly: true },
    );
    if (!revoked) {
      if (!(await findUserById(tx, userId))) throw new NotFoundError();
      throw new ConflictError('INVITE_NOT_PENDING');
    }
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
      details: { inviteId: revoked.id },
    });
    return revoked.id;
  });
  return { inviteId, revokedAt: now.toISOString() };
}

export async function reinviteUser(
  deps: AuthDependencies,
  ctx: RequestContext,
  rawUserId: string,
): Promise<InviteSent> {
  const userId = targetUserId(ctx, rawUserId);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const result = await ctx.db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (!user) throw new NotFoundError();
    if (!user.isActive) throw new ConflictError('USER_DEACTIVATED');
    if (user.activatedAt) throw new ConflictError('USER_EXISTS');
    const latest = await findLatestInviteStatus(tx, userId);
    if (latest === 'PENDING') throw new ConflictError('INVITE_ALREADY_PENDING');
    if (latest !== 'REVOKED') throw new ConflictError('INVITE_NOT_REVOKED');
    const roles = await currentInviteRoles(tx, userId);
    const inviteId = await insertInvite(tx, {
      userId,
      tokenHash: hash,
      roles,
      invitedBy: ctx.auth.userId,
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
      details: { inviteId },
    });
    return { inviteId, user };
  });
  const delivered = await sendInviteEmail(deps, result.user, token, expiresAt);
  return {
    inviteId: result.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
  };
}

const emailTaken = (code: string) =>
  new ConflictError(code, [{ path: 'body.email', code: 'taken' }]);

export async function changeInviteeEmail(
  deps: AuthDependencies,
  ctx: RequestContext,
  rawUserId: string,
  input: ChangeUserEmailInput,
): Promise<EmailChanged> {
  const userId = targetUserId(ctx, rawUserId);
  const { email, expectedVersion } = changeUserEmailSchema.parse(input);
  const now = ctx.clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const { token, hash } = generateInviteToken();
  const run = () =>
    ctx.db.transaction(async (tx) => {
      await lockPendingInvite(tx, userId);
      const user = await lockUser(tx, userId);
      if (!user) throw new NotFoundError();
      if (user.activatedAt) throw new ConflictError('USER_ACTIVATED');
      if (!user.isActive) throw new ConflictError('USER_DEACTIVATED');
      if (user.version !== expectedVersion)
        throw new ConflictError('STALE_STATE');
      if (user.email === email)
        throw new ValidationError(
          [{ path: 'body.email', code: 'unchanged' }],
          'EMAIL_UNCHANGED',
        );
      const roles = await currentInviteRoles(tx, userId);
      const taken = await emailTakenBy(tx, email);
      if (taken) throw emailTaken(taken.code);
      const [revoked] = await revokePendingInvites(
        tx,
        userId,
        ctx.auth.userId,
        now,
      );
      const version = await updateUserEmail(tx, userId, email, now);
      const inviteId = await insertInvite(tx, {
        userId,
        tokenHash: hash,
        roles,
        invitedBy: ctx.auth.userId,
        sentAt: now,
        expiresAt,
      });
      const revokedInviteId = revoked?.id ?? null;
      const write = { ...ctx, db: tx };
      await appendEvent(tx, write, {
        type: 'user.email_changed',
        subjectType: USER_SUBJECT,
        subjectId: userId,
        payload: { inviteId, revokedInviteId, roles },
        pii: { email: { old: user.email, new: email } },
      });
      await writeAudit(tx, write, {
        action: 'user.email_changed',
        entityType: 'user',
        entityId: userId,
        before: { email: user.email },
        after: { email },
        details: { inviteId, revokedInviteId },
      });
      return { inviteId, version, fullName: user.fullName };
    });
  let result: Awaited<ReturnType<typeof run>>;
  try {
    result = await run();
  } catch (error) {
    const pg = pgErrorInfo(error);
    if (pg?.sqlState === '23505' && pg.constraint === 'app_user_email_uq')
      throw emailTaken('INVITE_PENDING');
    throw error;
  }
  const delivered = await sendInviteEmail(
    deps,
    { email, fullName: result.fullName },
    token,
    expiresAt,
  );
  return {
    inviteId: result.inviteId,
    expiresAt: expiresAt.toISOString(),
    delivered,
    version: result.version,
  };
}
