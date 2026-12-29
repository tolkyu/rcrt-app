import { excludesInviting } from '../../lib/invite-rules';
import { isInvitePermission } from './invite-scope';
import { PERMISSIONS, type PermissionCode } from './permissions';
import { BUILTIN_ROLES, GLOBAL_ROLES, type Grant } from './roles';
import {
  isRoleCode,
  type BuiltinRole,
  type RoleCode,
  type Scope,
  type UserId,
  type VerticalId,
} from './types';

export type AuthAssurance = 'aal1' | 'aal2';

export interface ResolvedGrant {
  readonly scope: Scope;
  readonly verticalIds: readonly VerticalId[] | 'ALL';
}

export interface AuthContext {
  readonly userId: UserId;
  readonly grants: ReadonlyMap<PermissionCode, readonly ResolvedGrant[]>;
  readonly aal: AuthAssurance;
  readonly mfaRequired: boolean;
  readonly mfaWithheld: ReadonlySet<PermissionCode>;
  readonly mfaWithheldGrants: ReadonlyMap<
    PermissionCode,
    readonly ResolvedGrant[]
  >;
  readonly timezone: string;
  readonly assignments: readonly StoredAssignment[];
}

export type RoleDefinitions = Readonly<
  Partial<Record<RoleCode, readonly Grant[]>>
>;

export interface StoredAssignment {
  readonly role: string;
  readonly verticalId: string | null;
}

const scopeKey = (permission: PermissionCode, scope: Scope) =>
  scope.kind === 'VERTICAL_FROM_STAGE'
    ? `${permission}|${scope.kind}|${scope.stage}`
    : `${permission}|${scope.kind}`;

const needsAal2 = (permission: PermissionCode, scope: Scope) =>
  scope.kind === 'GLOBAL' || PERMISSIONS[permission].mfa;

const isGlobalRole = (role: RoleCode) => GLOBAL_ROLES.has(role as BuiltinRole);

interface Draft {
  permission: PermissionCode;
  scope: Scope;
  verticalIds: Set<VerticalId> | 'ALL';
}

function resolveDrafts(
  drafts: ReadonlyMap<string, Draft>,
): Map<PermissionCode, ResolvedGrant[]> {
  const grants = new Map<PermissionCode, ResolvedGrant[]>();
  for (const draft of drafts.values()) {
    const list = grants.get(draft.permission) ?? [];
    list.push({
      scope: draft.scope,
      verticalIds:
        draft.verticalIds === 'ALL' ? 'ALL' : [...draft.verticalIds].sort(),
    });
    grants.set(draft.permission, list);
  }
  return grants;
}

export function buildAuthContext(
  input: {
    readonly userId: UserId;
    readonly roles: readonly StoredAssignment[];
    readonly aal: AuthAssurance;
    readonly timezone: string;
    readonly canInvite?: boolean;
  },
  definitions: RoleDefinitions = BUILTIN_ROLES,
): AuthContext {
  const drafts = new Map<string, Draft>();
  const withheldDrafts = new Map<string, Draft>();
  const withheld = new Set<PermissionCode>();
  let mfaRequired = false;
  const canInvite = input.canInvite && !excludesInviting(input.roles);

  for (const assignment of input.roles) {
    const { role } = assignment;
    if (!isRoleCode(role) || !Object.hasOwn(definitions, role)) continue;
    if (isGlobalRole(role) !== (assignment.verticalId === null)) continue;
    const verticalId = assignment.verticalId as VerticalId | null;
    for (const { permission, scope } of definitions[role] ?? []) {
      const legal: readonly string[] = PERMISSIONS[permission].scopes;
      if (!legal.includes(scope.kind)) continue;
      const global = scope.kind === 'GLOBAL';
      if (global !== (verticalId === null)) continue;
      if (!global && !canInvite && isInvitePermission(permission)) continue;
      const held = needsAal2(permission, scope) && input.aal !== 'aal2';
      if (held) {
        mfaRequired = true;
        withheld.add(permission);
      }
      const target = held ? withheldDrafts : drafts;
      const key = scopeKey(permission, scope);
      const draft = target.get(key) ?? {
        permission,
        scope,
        verticalIds: global ? 'ALL' : new Set<VerticalId>(),
      };
      if (draft.verticalIds !== 'ALL' && verticalId) {
        draft.verticalIds.add(verticalId);
      }
      target.set(key, draft);
    }
  }

  const grants = resolveDrafts(drafts);
  for (const permission of grants.keys()) withheld.delete(permission);

  return {
    userId: input.userId,
    grants,
    aal: input.aal,
    mfaRequired,
    mfaWithheld: withheld,
    mfaWithheldGrants: resolveDrafts(withheldDrafts),
    timezone: input.timezone,
    assignments: input.roles,
  };
}

export function countingAuthFromRolesGranting(
  ctx: AuthContext,
  permission: PermissionCode,
  definitions: RoleDefinitions = BUILTIN_ROLES,
): AuthContext {
  return buildAuthContext(
    {
      userId: ctx.userId,
      roles: ctx.assignments.filter(
        ({ role }) =>
          isRoleCode(role) &&
          definitions[role]?.some((grant) => grant.permission === permission),
      ),
      aal: ctx.aal,
      timezone: ctx.timezone,
    },
    definitions,
  );
}

export function requiresMfa(ctx: AuthContext): boolean {
  if (ctx.mfaWithheld.size > 0) return true;
  for (const [permission, grants] of ctx.grants) {
    if (grants.some((grant) => needsAal2(permission, grant.scope))) return true;
  }
  return false;
}
