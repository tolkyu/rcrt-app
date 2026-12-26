import type {
  OpenPolygraphs,
  OpenPolygraphsQuery,
} from '../../lib/schemas/open-applications';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { OPEN_APPLICATIONS_LIMIT } from '../../lib/user-constants';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { ForbiddenError, NotFoundError } from '../http/errors';
import { uuidOf } from '../http/params';
import { listOpenPolygraphs, userExists } from '../repositories/open-work';
import { listEligiblePolygraphHrByVertical } from '../repositories/polygraph-eligibility';

export async function listOpenPolygraphsOfUser(
  ctx: RequestContext,
  rawUserId: string,
  query: OpenPolygraphsQuery,
): Promise<OpenPolygraphs> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'polygraph.assign')) throw new ForbiddenError();
  const userId = uuidOf(rawUserId);
  if (!userId || !(await userExists(ctx.db, userId))) throw new NotFoundError();
  const { items, total } = await listOpenPolygraphs(ctx.db, {
    userId,
    scope: applicationReadWhere(ctx.auth),
    assignScope: applicationWriteWhere(ctx.auth, 'polygraph.assign'),
    candidateRead: candidateReadWhere(ctx.auth),
    keptVerticalIds: query.keepVerticalIds ?? [],
    limit: OPEN_APPLICATIONS_LIMIT,
  });
  const verticalIds = [...new Set(items.map((item) => item.verticalId))];
  const verticalOrder = new Map(verticalIds.map((id, index) => [id, index]));
  const assignees = (
    await listEligiblePolygraphHrByVertical(ctx.db, verticalIds)
  )
    .filter((person) => person.id !== userId)
    .sort(
      (a, b) =>
        verticalOrder.get(a.verticalId)! - verticalOrder.get(b.verticalId)!,
    )
    .map(({ verticalId, id, fullName }) => ({
      verticalId,
      userId: id,
      fullName,
    }));
  return {
    total,
    items: items.map((item) => ({
      ...item,
      vacancyNumber: formatVacancyNumber(BigInt(item.vacancyNumber)),
    })),
    assignees,
  };
}
