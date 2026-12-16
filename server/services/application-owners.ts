import { and } from 'drizzle-orm';
import type { ApplicationOwners } from '@/lib/schemas/application';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { addsApplicationsIn } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError, NotFoundError } from '../http/errors';
import { findReadableCandidateVertical } from '../repositories/application';
import { findEligibleSourcers } from '../repositories/sourcer-eligibility';

export async function listApplicationOwners(
  ctx: RequestContext,
  candidateId: string,
): Promise<ApplicationOwners> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'application.create')) throw new ForbiddenError();
  const verticalId = await findReadableCandidateVertical(
    ctx.db,
    and(candidateReadWhere(ctx.auth), candidatePoolVisibleWhere(ctx.auth))!,
    candidateId,
  );
  if (!verticalId) throw new NotFoundError();
  if (!addsApplicationsIn(ctx.auth, verticalId)) throw new ForbiddenError();
  const rows = await findEligibleSourcers(ctx.db, [verticalId]);
  const actorId = ctx.auth.userId;
  return {
    items: rows.map(({ id, fullName }) => ({ id, fullName })),
    defaultOwnerId: rows.some((row) => row.id === actorId) ? actorId : null,
  };
}
