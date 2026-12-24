import { GLOBAL_ROLE_CODES } from './roles';

export const INVITE_RULES = [
  {
    head: 'HEAD_RECRUITER',
    role: 'RECRUITER',
    permission: 'user.invite.recruiter',
  },
  { head: 'HEAD_HR', role: 'HR', permission: 'user.invite.hr' },
] as const;

export const excludesInviting = (roles: readonly { readonly role: string }[]) =>
  roles.some(({ role }) =>
    (GLOBAL_ROLE_CODES as readonly string[]).includes(role),
  );

export type InvitedRole = (typeof INVITE_RULES)[number]['role'];

export function revokedByRemovingRoles(
  right: {
    readonly pendingCount: number;
    readonly pairs: readonly {
      readonly role: string;
      readonly vertical: { readonly id: string };
      readonly pendingCount: number;
    }[];
  },
  remaining: readonly {
    readonly role: string;
    readonly verticalId: string | null;
  }[],
): number {
  const kept = right.pairs.filter((pair) =>
    INVITE_RULES.some(
      (rule) =>
        rule.role === pair.role &&
        remaining.some(
          (role) =>
            role.role === rule.head && role.verticalId === pair.vertical.id,
        ),
    ),
  );
  if (kept.length === 0 || excludesInviting(remaining))
    return right.pendingCount;
  const lost = right.pairs
    .filter((pair) => !kept.includes(pair))
    .reduce((sum, pair) => sum + pair.pendingCount, 0);
  return Math.min(lost, right.pendingCount);
}
