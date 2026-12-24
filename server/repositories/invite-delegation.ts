import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { InvitePair } from '../authz/invite-scope';
import type { DbExecutor } from '../db';
import {
  appUser,
  auditLog,
  userInvite,
  userRole,
  vertical,
} from '../db/schema';

export async function findInviterRight(
  db: DbExecutor,
  userId: string,
  lock: 'share' | 'none',
) {
  const query = db
    .select({
      isActive: appUser.isActive,
      inviteRightGrantedAt: appUser.inviteRightGrantedAt,
    })
    .from(appUser)
    .where(eq(appUser.id, userId));
  const [row] = await (lock === 'share' ? query.for('share') : query);
  return row ?? null;
}

export async function setInviteRightColumns(
  db: DbExecutor,
  userId: string,
  grant: { by: string; at: Date } | null,
) {
  await db
    .update(appUser)
    .set({
      inviteRightGrantedAt: grant?.at ?? null,
      inviteRightGrantedBy: grant?.by ?? null,
    })
    .where(eq(appUser.id, userId));
}

export async function revokeUncoveredDelegatedInvites(
  db: DbExecutor,
  input: {
    inviterId: string;
    remaining: readonly InvitePair[];
    revokedBy: string;
    now: Date;
  },
) {
  return db
    .update(userInvite)
    .set({
      status: 'REVOKED',
      revokedAt: input.now,
      revokedBy: input.revokedBy,
      version: sql`${userInvite.version} + 1`,
    })
    .where(
      and(
        eq(userInvite.invitedBy, input.inviterId),
        eq(userInvite.delegated, true),
        eq(userInvite.status, 'PENDING'),
        sql`not (${userInvite.roles} <@ ${JSON.stringify(input.remaining)}::jsonb)`,
      ),
    )
    .returning({ id: userInvite.id, userId: userInvite.userId });
}

export async function findLatestInvite(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({
      id: userInvite.id,
      status: userInvite.status,
      invitedBy: userInvite.invitedBy,
      delegated: userInvite.delegated,
      revokedBy: userInvite.revokedBy,
    })
    .from(userInvite)
    .where(eq(userInvite.userId, userId))
    .orderBy(
      desc(sql`${userInvite.status} = 'PENDING'`),
      desc(userInvite.createdAt),
      desc(userInvite.id),
    )
    .limit(1);
  return row ?? null;
}

export async function delegatedSendUsage(
  db: DbExecutor,
  actorId: string,
  since: Date,
) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      oldest: sql<string | null>`min(${auditLog.occurredAt})`,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actorId, actorId),
        sql`${auditLog.occurredAt} > ${since.toISOString()}::timestamptz`,
        sql`((${auditLog.action} in ('user.invited', 'user.invite_resent', 'user.reinvited') and ${auditLog.details}->>'delegated' = 'true') or (${auditLog.action} = 'user.invite_denied' and ${auditLog.details}->>'reason' = 'EMAIL_TAKEN'))`,
      ),
    );
  return {
    count: row?.count ?? 0,
    oldest: row?.oldest ? new Date(row.oldest) : null,
  };
}

const assignmentSchema = z.object({
  role: z.string(),
  verticalId: z.uuid().nullable(),
});
const instant = z.coerce.date();
const ownInviteRowSchema = z.object({
  inviteId: z.uuid(),
  userId: z.uuid(),
  fullName: z.string(),
  email: z.string(),
  status: z.enum(['PENDING', 'ACCEPTED', 'REVOKED']),
  sentAt: instant,
  expiresAt: instant,
  revokedBy: z.uuid().nullable(),
  open: z.boolean(),
  sentRoles: z.array(assignmentSchema),
  currentRoles: z.array(assignmentSchema),
  verticalNames: z.record(z.string(), z.string()),
});
export type OwnInviteRow = z.infer<typeof ownInviteRowSchema>;

export async function listOwnInvites(
  db: DbExecutor,
  inviterId: string,
  afterInviteId: string | null,
  limit: number,
): Promise<OwnInviteRow[]> {
  const after = afterInviteId
    ? sql`and (i.created_at, i.id) < (select c.created_at, c.id from ${userInvite} c
        where c.id = ${afterInviteId}::uuid and c.invited_by = ${inviterId}::uuid)`
    : sql``;
  const rows = await db.execute(sql`
    select i.id as "inviteId", u.id as "userId", u.full_name as "fullName", u.email,
      i.status, i.sent_at as "sentAt", i.expires_at as "expiresAt",
      i.revoked_by as "revokedBy",
      (u.is_active and u.activated_at is null) as open,
      i.roles as "sentRoles",
      coalesce((
        select json_agg(json_build_object('role', r.role, 'verticalId', r.vertical_id))
        from ${userRole} r where r.user_id = u.id
      ), '[]'::json) as "currentRoles",
      (select coalesce(json_object_agg(v.id, v.name), '{}'::json) from ${vertical} v
        where v.id::text in (select x->>'verticalId' from jsonb_array_elements(i.roles) x)
      ) as "verticalNames"
    from ${userInvite} i
    join ${appUser} u on u.id = i.user_id
    where i.invited_by = ${inviterId}::uuid and i.delegated
      and not exists (
        select 1 from ${userInvite} n where n.user_id = i.user_id and n.id <> i.id
          and (n.status = 'PENDING', n.created_at, n.id) > (i.status = 'PENDING', i.created_at, i.id)
      )
      ${after}
    order by i.created_at desc, i.id desc
    limit ${limit + 1}
  `);
  return z.array(ownInviteRowSchema).parse([...rows]);
}
