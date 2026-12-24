import {
  excludesInviting,
  INVITE_RULES,
  type InvitedRole,
} from '../../lib/invite-rules';
import { NotFoundError } from '../http/errors';
import { hasAnyGrant, requirePermission } from './can';
import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';

export { INVITE_RULES, type InvitedRole };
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
  if (excludesInviting(assignments)) return [];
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

export function inviterPairsOf(auth: AuthContext): InvitePair[] {
  return hasAnyGrant(auth, 'settings.users.manage')
    ? []
    : grantedInvitePairs(auth);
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
