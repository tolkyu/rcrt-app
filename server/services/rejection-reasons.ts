import type {
  RejectionReasonOptions,
  RejectionReasonQuery,
} from '@/lib/schemas/application';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { PermissionCode } from '../authz/permissions';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError } from '../http/errors';
import { listOfferedRejectionReasons } from '../repositories/application';

const AUDIENCE_GRANTS = {
  RECRUITER: ['application.reject.recruiting'],
  HR: ['application.reject.hr'],
  TEAM_LEAD: ['application.tl_decision', 'application.tl_decision.on_behalf'],
  TL_INTERVIEW: ['application.interview.reject'],
  PROBATION_FAIL: ['probation.fail'],
} as const satisfies Record<
  NonNullable<RejectionReasonQuery['audience']>,
  readonly PermissionCode[]
>;

export async function listRejectionReasons(
  ctx: RequestContext,
  query: RejectionReasonQuery = {},
): Promise<RejectionReasonOptions> {
  const audience = query.audience ?? 'RECRUITER';
  requirePermission(ctx.auth, 'application.read');
  if (!AUDIENCE_GRANTS[audience].some((code) => hasAnyGrant(ctx.auth, code)))
    throw new ForbiddenError();
  return { items: await listOfferedRejectionReasons(ctx.db, audience) };
}
