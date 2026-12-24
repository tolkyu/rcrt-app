import { sortRoles } from '../../lib/roles';
import {
  decodeTimeIdCursor,
  encodeTimeIdCursor,
} from '../../lib/schemas/cursor';
import {
  userEventsQuerySchema,
  userListQuerySchema,
  type UserDetail,
  type UserEventPage,
  type UserEventsQuery,
  type UserListItem,
  type UserListQuery,
  type UserPage,
} from '../../lib/schemas/user';
import { hasAnyGrant, requirePermission } from '../authz/can';
import { invitePairs } from '../authz/invite-scope';
import { GLOBAL_ROLES } from '../authz/roles';
import type { BuiltinRole } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { uuidOf } from '@/server/http/params';
import { NotFoundError } from '../http/errors';
import {
  countUsers,
  findUserDetail,
  listUserEvents,
  listUsers,
  userExists,
  type UserDetailRow,
  type UserListRow,
} from '../repositories/user';
import { userEventView } from './user-timeline';
import { rateLimitSecret } from '../config/runtime';
import { consumeSearchRateLimit } from '../security/rate-limit';

const asList = <T>(value: T | T[] | undefined): T[] | undefined =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

const requiresMfa = (roles: readonly { role: string }[]) =>
  roles.some((r) => GLOBAL_ROLES.has(r.role as BuiltinRole));

function mfaOf(
  row: Pick<UserListRow, 'status' | 'mfaLockedUntil' | 'factors' | 'roles'>,
  now: Date,
): UserListItem['mfa'] {
  const base = { factors: row.factors, lockedUntil: null };
  if (row.status !== 'ACTIVE') return { ...base, state: 'NONE' };
  if (row.mfaLockedUntil && row.mfaLockedUntil > now)
    return {
      ...base,
      state: 'LOCKED',
      lockedUntil: row.mfaLockedUntil.toISOString(),
    };
  if (row.factors > 0) return { ...base, state: 'ENABLED' };
  return requiresMfa(row.roles)
    ? { ...base, state: 'REQUIRED_MISSING' }
    : { ...base, state: 'OFF' };
}

const rolesOf = (rows: UserListRow['roles']) =>
  sortRoles(
    rows.map((r) => ({
      role: r.role,
      vertical:
        r.verticalId && r.verticalName
          ? { id: r.verticalId, name: r.verticalName }
          : null,
    })),
  );

function toItem(row: UserListRow, now: Date): UserListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    status: row.status,
    inviteExpiresAt:
      row.status === 'INVITED' || row.status === 'INVITE_EXPIRED'
        ? (row.inviteExpiresAt?.toISOString() ?? null)
        : null,
    roles: rolesOf(row.roles),
    mfa: mfaOf(row, now),
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  };
}

export async function listUserPage(
  ctx: RequestContext,
  input: UserListQuery,
): Promise<UserPage> {
  requirePermission(ctx.auth, 'settings.users.manage');
  const query = userListQuerySchema.parse(input);
  if (query.q) await consumeSearchRateLimit(ctx, rateLimitSecret());
  const filters = {
    search: query.q,
    statuses: asList(query.status),
    roles: asList(query.role),
    verticals: asList(query.vertical),
  };
  const now = ctx.clock.now();
  const [rows, total] = await Promise.all([
    listUsers(ctx.db, filters, query.cursor ?? null, query.limit, now),
    query.cursor ? null : countUsers(ctx.db, filters, now),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toItem(row, now)),
    total,
    nextCursor: rows.length > query.limit && last ? last.id : null,
  };
}

function inviteRightOf(row: UserDetailRow): UserDetail['inviteRight'] {
  if (row.status === 'DEACTIVATED') return null;
  const names = new Map(
    row.roles.map((r) => [r.verticalId, r.verticalName] as const),
  );
  const pairs = invitePairs(row.roles).map(({ role, verticalId }) => ({
    role,
    vertical: { id: verticalId, name: names.get(verticalId) ?? '' },
    pendingCount: row.delegatedPending.filter((sent) =>
      sent.some((s) => s.role === role && s.verticalId === verticalId),
    ).length,
  }));
  return pairs.length
    ? {
        enabled: row.canInvite,
        pendingCount: row.delegatedPending.length,
        pendingRoles: row.delegatedPending,
        pairs,
      }
    : null;
}

const INVITE_STATUSES = new Set(['INVITED', 'INVITE_EXPIRED', 'REVOKED']);
export async function getUserDetail(
  ctx: RequestContext,
  rawUserId: string,
): Promise<UserDetail> {
  requirePermission(ctx.auth, 'settings.users.manage');
  const userId = uuidOf(rawUserId);
  if (!userId) throw new NotFoundError();
  const now = ctx.clock.now();
  const row = await findUserDetail(ctx.db, userId, now);
  if (!row) throw new NotFoundError();
  const iso = (value: Date | null) => value?.toISOString() ?? null;
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    activatedAt: iso(row.activatedAt),
    deactivatedAt: iso(row.deactivatedAt),
    lastLoginAt: iso(row.lastLoginAt),
    roles: rolesOf(row.roles),
    teamLeadPriorities: hasAnyGrant(ctx.auth, 'settings.priorities.manage')
      ? row.priorities.map((p) => ({
          vertical: { id: p.verticalId, name: p.verticalName },
          priority: p.priority,
        }))
      : [],
    invitation:
      INVITE_STATUSES.has(row.status) && row.inviteSentAt && row.inviteExpiresAt
        ? {
            sentAt: row.inviteSentAt.toISOString(),
            expiresAt: row.inviteExpiresAt.toISOString(),
            resendCount: row.inviteResendCount ?? 0,
            revokedAt: iso(row.inviteRevokedAt),
            revokedBy:
              row.inviteRevokedById &&
              row.inviteRevokedByName !== null &&
              row.inviteRevokedByActive !== null
                ? {
                    id: row.inviteRevokedById,
                    fullName: row.inviteRevokedByName,
                    isActive: row.inviteRevokedByActive,
                  }
                : null,
          }
        : null,
    mfa: mfaOf(row, now),
    invitedBy:
      row.invitedById &&
      row.invitedByName !== null &&
      row.invitedByActive !== null
        ? {
            id: row.invitedById,
            fullName: row.invitedByName,
            isActive: row.invitedByActive,
          }
        : null,
    inviteRight: inviteRightOf(row),
    mfaRequired: requiresMfa(row.roles),
    lastActiveAdmin: row.lastActiveAdmin,
    version: row.version,
  };
}

export async function listUserEventPage(
  ctx: RequestContext,
  rawUserId: string,
  input: UserEventsQuery,
): Promise<UserEventPage> {
  requirePermission(ctx.auth, 'settings.users.manage');
  const query = userEventsQuerySchema.parse(input);
  const userId = uuidOf(rawUserId);
  if (!userId) throw new NotFoundError();
  const cursor = query.cursor ? decodeTimeIdCursor(query.cursor) : null;
  const [exists, rows] = await Promise.all([
    userExists(ctx.db, userId),
    listUserEvents(ctx.db, userId, cursor, query.limit),
  ]);
  if (!exists) throw new NotFoundError();
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(userEventView),
    nextCursor:
      rows.length > query.limit && last ? encodeTimeIdCursor(last) : null,
  };
}
