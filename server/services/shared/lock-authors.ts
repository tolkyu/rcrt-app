import { buildAuthContext } from '../../authz/context';
import type { UserId, VerticalId } from '../../authz/types';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import { ForbiddenError } from '../../http/errors';
import { isEligiblePolygraphHrRow } from '../../repositories/polygraph-eligibility';
import { isEligibleRecruiterRow } from '../../repositories/recruiter-eligibility';
import { isEligibleSourcerRow } from '../../repositories/sourcer-eligibility';
import { isEligibleTeamLeadRow } from '../../repositories/team-lead-eligibility';
import { listRoleAssignments, lockUsersShared } from '../../repositories/user';

export async function lockParties(tx: DbExecutor, userIds: readonly string[]) {
  const involved = [...new Set(userIds)].sort();
  const locked = await lockUsersShared(tx, involved);
  const roles = await listRoleAssignments(tx, involved);
  const eligibleIn =
    (isEligibleRow: typeof isEligibleTeamLeadRow) =>
    (userId: string, verticalId: VerticalId) => {
      const user = locked.find((row) => row.id === userId);
      return (
        user !== undefined &&
        roles.some(
          (role) =>
            role.userId === userId &&
            role.verticalId === verticalId &&
            isEligibleRow(user, role),
        )
      );
    };
  return {
    locked,
    roles,
    isEligibleTeamLead: eligibleIn(isEligibleTeamLeadRow),
    isEligibleRecruiter: eligibleIn(isEligibleRecruiterRow),
    isEligibleSourcer: eligibleIn(isEligibleSourcerRow),
    isEligiblePolygraphHr: eligibleIn(isEligiblePolygraphHrRow),
  };
}

export async function lockAuthors(
  ctx: RequestContext,
  tx: DbExecutor,
  others: readonly string[],
) {
  const { locked, roles, ...eligibility } = await lockParties(tx, [
    ctx.auth.userId,
    ...others,
  ]);
  if (!locked.some((user) => user.id === ctx.auth.userId && user.isActive))
    throw new ForbiddenError();
  return {
    locked,
    roles,
    auth: buildAuthContext({
      userId: ctx.auth.userId as UserId,
      roles: roles.filter((role) => role.userId === ctx.auth.userId),
      aal: ctx.auth.aal,
      timezone: ctx.auth.timezone,
    }),
    ...eligibility,
  };
}
