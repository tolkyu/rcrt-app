import { NotFoundError } from '../http/errors';
import { hasAnyGrant, requirePermission } from './can';
import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';

export const INVITE_RULES = [
  {
    head: 'HEAD_RECRUITER',
    role: 'RECRUITER',
    permission: 'user.invite.recruiter',
  },
  { head: 'HEAD_HR', role: 'HR', permission: 'user.invite.hr' },
] as const satisfies readonly {
  head: string;
  role: string;
  permission: PermissionCode;
}[];

export type InvitedRole = (typeof INVITE_RULES)[number]['role'];
export interface InvitePair {
  readonly role: InvitedRole;
  readonly verticalId: string;
}
interface Assignment {
  readonly role: string;
  readonly verticalId: string | null;
}

export const isInvitePermission = (permission: PermissionCode) =>
  INVITE_RULES.some((rule) => rule.permission === permission);

export function invitePairs(assignments: readonly Assignment[]): InvitePair[] {
  return assignments.flatMap(({ role, verticalId }) =>
    INVITE_RULES.flatMap((rule) =>
      rule.head === role && verticalId ? [{ role: rule.role, verticalId }] : [],
    ),
  );
}

export function grantedInvitePairs(auth: AuthContext): InvitePair[] {
  return INVITE_RULES.flatMap((rule) =>
    (auth.grants.get(rule.permission) ?? []).flatMap((grant) =>
      grant.verticalIds === 'ALL'
        ? []
        : grant.verticalIds.map((verticalId) => ({
            role: rule.role,
            verticalId,
          })),
    ),
  );
}

export function withinPairs(
  roles: readonly Assignment[],
  pairs: readonly InvitePair[],
): boolean {
  return (
    roles.length > 0 &&
    roles.every(({ role, verticalId }) =>
      pairs.some(
        (pair) => pair.role === role && pair.verticalId === verticalId,
      ),
    )
  );
}

export function inviteActor(auth: AuthContext): 'MANAGE' | 'DELEGATE' {
  if (hasAnyGrant(auth, 'settings.users.manage')) return 'MANAGE';
  if (INVITE_RULES.some((rule) => hasAnyGrant(auth, rule.permission)))
    return 'DELEGATE';
  requirePermission(auth, 'settings.users.manage');
  throw new NotFoundError();
}
