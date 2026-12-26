import type { ApplicationDetail } from '../../lib/schemas/candidate-card';
import { requirePermission } from '../authz/can';
import {
  applicationDetailScopes,
  applicationReadWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import { findCardApplication } from '../repositories/candidate-card-application';
import { findApplicationRefs } from '../repositories/application-transition';
import { presentApplication } from './candidate-card';
import { readApplicationPolygraph } from './polygraph-read';

export async function getApplication(
  ctx: RequestContext,
  applicationId: string,
): Promise<ApplicationDetail> {
  requirePermission(ctx.auth, 'application.read');
  const id = uuidOf(applicationId);
  if (!id) throw new NotFoundError();
  const row = await findCardApplication(
    ctx.db,
    id,
    applicationDetailScopes(ctx.auth),
    candidateRowReadWhere(ctx.auth),
  );
  if (!row) throw new NotFoundError();
  const [linked, polygraph] = await Promise.all([
    Promise.all(
      [row.routedFromApplicationId, row.reactivatedFromApplicationId].map(
        async (linkedId) =>
          linkedId &&
          (await findApplicationRefs(
            ctx.db,
            applicationReadWhere(ctx.auth),
            linkedId,
          ))
            ? linkedId
            : null,
      ),
    ),
    readApplicationPolygraph(ctx, row),
  ]);
  const visibleIds = new Set(linked.filter((linkedId) => linkedId !== null));
  return {
    ...presentApplication(ctx, row, visibleIds),
    candidateId: row.candidateId,
    ...(polygraph.latest ? { polygraphDetails: polygraph } : {}),
  };
}
