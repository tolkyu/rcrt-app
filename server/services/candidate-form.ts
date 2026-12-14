import { can, hasAnyGrant } from '../authz/can';
import { authorizeCandidateCreate } from '../authz/candidate-create';
import type { VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError } from '../http/errors';
import { findEligibleSourcers } from '../repositories/sourcer-eligibility';

export interface SourcerOption {
  readonly id: string;
  readonly fullName: string;
}

export async function getCandidateCreateOptions(
  ctx: RequestContext,
  visible: readonly { id: string; name: string }[],
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) throw new ForbiddenError();
  const verticals = visible.filter((vertical) =>
    can(ctx.auth, 'candidate.create', {
      type: 'vertical',
      id: vertical.id as VerticalId,
    }),
  );
  const picked = verticals.filter(
    (vertical) =>
      authorizeCandidateCreate(ctx.auth, vertical.id as VerticalId) === 'PICK',
  );
  if (picked.length === 0) return { verticals, sourcers: null };
  const rows = await findEligibleSourcers(
    ctx.db,
    picked.map((vertical) => vertical.id),
    ctx.auth.userId,
  );
  const sourcers: Record<string, SourcerOption[]> = {};
  for (const { verticalId, id, fullName } of rows)
    (sourcers[verticalId] ??= []).push({ id, fullName });
  return { verticals, sourcers };
}
