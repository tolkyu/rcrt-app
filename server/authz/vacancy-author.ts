import type { AuthContext } from './context';
import type { PermissionCode } from './permissions';
import type { VerticalId } from './types';

type VerticalSet = 'ALL' | ReadonlySet<VerticalId>;

export function grantedVerticals(
  ctx: AuthContext,
  permission: PermissionCode,
): VerticalSet {
  const ids = new Set<VerticalId>();
  for (const grant of ctx.grants.get(permission) ?? []) {
    if (grant.scope.kind === 'GLOBAL' || grant.verticalIds === 'ALL')
      return 'ALL';
    for (const id of grant.verticalIds) ids.add(id);
  }
  return ids;
}

const covers = (set: VerticalSet, id: VerticalId) =>
  set === 'ALL' || set.has(id);

export const grantCovers = (
  ctx: AuthContext,
  permission: PermissionCode,
  verticalId: VerticalId,
) => covers(grantedVerticals(ctx, permission), verticalId);

export const canSetCreateProbation = (ctx: AuthContext): boolean =>
  (ctx.grants.get('vacancy.probation_length.set') ?? []).some(
    (grant) => grant.scope.kind === 'GLOBAL',
  );

export const vacancyFormGrants = (
  ctx: AuthContext,
  verticalId: VerticalId,
) => ({
  canSetTeamLead: grantCovers(ctx, 'vacancy.team_lead.set', verticalId),
  canSetProbation: canSetCreateProbation(ctx),
});

function intersect(a: VerticalSet, b: VerticalSet): VerticalSet {
  if (a === 'ALL') return b;
  if (b === 'ALL') return a;
  return new Set([...a].filter((id) => b.has(id)));
}

function union(a: VerticalSet, b: VerticalSet): VerticalSet {
  if (a === 'ALL' || b === 'ALL') return 'ALL';
  return new Set([...a, ...b]);
}

export type VacancyAuthorKind = 'ASSIGNER' | 'SELF_ASSIGNER';

export function vacancyAuthorVerticals(ctx: AuthContext) {
  const create = grantedVerticals(ctx, 'vacancy.create');
  const assigner = intersect(
    create,
    grantedVerticals(ctx, 'vacancy.assign_recruiters'),
  );
  const selfAssigner = intersect(
    create,
    grantedVerticals(ctx, 'vacancy.self_assign'),
  );
  return { assigner, selfAssigner, any: union(assigner, selfAssigner) };
}

export function vacancyAuthorKind(
  ctx: AuthContext,
  verticalId: VerticalId,
): VacancyAuthorKind | null {
  const { assigner, selfAssigner } = vacancyAuthorVerticals(ctx);
  if (covers(assigner, verticalId)) return 'ASSIGNER';
  return covers(selfAssigner, verticalId) ? 'SELF_ASSIGNER' : null;
}

export const isNeverOpenedCancelled = (status: string, neverOpened: boolean) =>
  status === 'CANCELLED' && neverOpened;

export function authorVerticalIds(ctx: AuthContext): 'ALL' | string[] {
  const { any } = vacancyAuthorVerticals(ctx);
  return any === 'ALL' ? 'ALL' : [...any];
}

export function authorsAnywhere(ctx: AuthContext): boolean {
  const { any } = vacancyAuthorVerticals(ctx);
  return any === 'ALL' || any.size > 0;
}
