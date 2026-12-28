import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';
import type { VacancyRef, VerticalId } from './types';
import { grantCovers, grantedVerticals } from './vacancy-author';

type Facts = Pick<VacancyRef, 'verticalId' | 'status'>;

export function hasGrantCovering(
  ctx: AuthContext,
  permission: PermissionCode,
  verticalId: VerticalId,
): boolean {
  return (ctx.grants.get(permission) ?? []).some(
    (grant) =>
      (grant.scope.kind === 'GLOBAL' || grant.scope.kind === 'VERTICAL') &&
      (grant.verticalIds === 'ALL' || grant.verticalIds.includes(verticalId)),
  );
}

export function hasOwnGrant(
  ctx: AuthContext,
  permission: PermissionCode,
  verticalId: VerticalId,
  teamLeadId: string | null,
): boolean {
  return (
    teamLeadId !== null &&
    teamLeadId === ctx.userId &&
    (ctx.grants.get(permission) ?? []).some(
      (grant) =>
        grant.scope.kind === 'OWN' &&
        (grant.verticalIds === 'ALL' || grant.verticalIds.includes(verticalId)),
    )
  );
}

export const isTeamEditable = (status: Facts['status']): boolean =>
  status === 'OPEN' || status === 'ON_HOLD';

export const canSelfAssign = (
  ctx: AuthContext,
  vacancy: Facts & { readonly recruiters: readonly unknown[] },
): boolean =>
  grantCovers(ctx, 'vacancy.self_assign', vacancy.verticalId) &&
  vacancy.status === 'OPEN' &&
  vacancy.recruiters.length === 0;

export function selfAssignVerticals(ctx: AuthContext): 'ALL' | string[] {
  const set = grantedVerticals(ctx, 'vacancy.self_assign');
  return set === 'ALL' ? 'ALL' : [...set];
}

export const canAssignRecruiters = (
  ctx: AuthContext,
  vacancy: Facts,
): boolean =>
  hasGrantCovering(ctx, 'vacancy.assign_recruiters', vacancy.verticalId) &&
  isTeamEditable(vacancy.status);

export const isTeamLeadChangeable = (
  status: Facts['status'],
  hasProbation: boolean,
): boolean =>
  isTeamEditable(status) ||
  (hasProbation && (status === 'FILLED' || status === 'CANCELLED'));

export const canSetTeamLead = (
  ctx: AuthContext,
  vacancy: Facts & {
    readonly teamLead: unknown;
    readonly hasProbation: boolean;
  },
): boolean =>
  hasGrantCovering(ctx, 'vacancy.team_lead.set', vacancy.verticalId) &&
  isTeamLeadChangeable(vacancy.status, vacancy.hasProbation);
