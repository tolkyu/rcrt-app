import type { RejectionReasonOptions } from '@/lib/schemas/application';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError } from '../http/errors';
import { listOfferedRejectionReasons } from '../repositories/application';

export async function listRejectionReasons(
  ctx: RequestContext,
): Promise<RejectionReasonOptions> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'application.reject.recruiting'))
    throw new ForbiddenError();
  return { items: await listOfferedRejectionReasons(ctx.db) };
}
