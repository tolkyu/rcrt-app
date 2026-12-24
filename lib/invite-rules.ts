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
    readonly pendingRoles: readonly (readonly {
      readonly role: string;
      readonly verticalId: string | null;
    }[])[];
  },
  remaining: readonly {
    readonly role: string;
    readonly verticalId: string | null;
  }[],
): number {
  const kept = new Set(
    excludesInviting(remaining)
      ? []
      : INVITE_RULES.flatMap((rule) =>
          remaining
            .filter((held) => held.role === rule.head)
            .map((held) => `${rule.role}|${held.verticalId}`),
        ),
  );
  return right.pendingRoles.filter(
    (sent) =>
      !sent.every((pair) => kept.has(`${pair.role}|${pair.verticalId}`)),
  ).length;
}
