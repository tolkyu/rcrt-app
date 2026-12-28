import type { AuthContext } from './context';
import type { VacancyRef } from './types';
import { canAssignRecruiters, canSetTeamLead } from './vacancy-assignment';
import { permittedStatusActions } from './vacancy-status';

type Facts = Pick<VacancyRef, 'verticalId' | 'status'> & {
  readonly teamLead: { readonly id: string } | null;
  readonly hasProbation: boolean;
};

const afterStepUp = (ctx: AuthContext): AuthContext => {
  const grants = new Map(ctx.grants);
  for (const [permission, withheld] of ctx.mfaWithheldGrants) {
    grants.set(permission, [...(grants.get(permission) ?? []), ...withheld]);
  }
  return { ...ctx, grants, mfaWithheldGrants: new Map() };
};

export const needsTeamLeadMfa = (ctx: AuthContext, vacancy: Facts): boolean =>
  ctx.mfaWithheldGrants.size > 0 &&
  canSetTeamLead(afterStepUp(ctx), vacancy) &&
  !canSetTeamLead(ctx, vacancy);

export function needsMfa(ctx: AuthContext, vacancy: Facts): boolean {
  if (ctx.mfaWithheldGrants.size === 0) return false;
  const later = afterStepUp(ctx);
  const facts = { ...vacancy, teamLeadId: vacancy.teamLead?.id ?? null };
  return (
    (canAssignRecruiters(later, vacancy) &&
      !canAssignRecruiters(ctx, vacancy)) ||
    needsTeamLeadMfa(ctx, vacancy) ||
    permittedStatusActions(later, facts).length >
      permittedStatusActions(ctx, facts).length
  );
}
