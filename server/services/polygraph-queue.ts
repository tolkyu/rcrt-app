import { POLYGRAPH_QUEUE_PAGE } from '../../lib/polygraph-options';
import type {
  PolygraphQueue,
  PolygraphQueueQuery,
} from '../../lib/schemas/polygraph-queue';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  polygraphQueueScopes,
  type PolygraphQueueScopes,
} from '../authz/task-scope';
import type { RequestContext } from '../context/request-context';
import { polygraphState } from '../domain/polygraph/state';
import { ForbiddenError } from '../http/errors';
import {
  hasCandidatesAtPolygraph,
  listPolygraphQueueRows,
  polygraphQueueSql,
} from '../repositories/polygraph-queue';

export function hasPolygraphQueue(auth: AuthContext): boolean {
  const { head, hr } = polygraphQueueScopes(auth);
  return head !== null || hr !== null;
}

async function emptyReason(
  db: RequestContext['db'],
  scopes: PolygraphQueueScopes,
): Promise<NonNullable<PolygraphQueue['emptyReason']>> {
  if (scopes.head && (await hasCandidatesAtPolygraph(db, scopes, scopes.head)))
    return 'NOTHING_TO_REVIEW';
  if (scopes.hr && (await hasCandidatesAtPolygraph(db, scopes, scopes.hr)))
    return 'NONE_ASSIGNED';
  return 'NONE_AT_STAGE';
}

export async function listPolygraphQueue(
  ctx: RequestContext,
  query: PolygraphQueueQuery = {},
): Promise<PolygraphQueue> {
  requirePermission(ctx.auth, 'application.read');
  const scopes = polygraphQueueScopes(ctx.auth);
  if (!scopes.head && !scopes.hr) throw new ForbiddenError();
  const rows = await listPolygraphQueueRows(
    ctx.db,
    polygraphQueueSql(
      scopes,
      ctx.auth.userId,
      POLYGRAPH_QUEUE_PAGE + 1,
      query.cursor,
    ),
  );
  const page = rows.slice(0, POLYGRAPH_QUEUE_PAGE);
  return {
    items: page.map((row) => ({
      applicationId: row.application_id,
      candidateId: row.candidate_id,
      candidateName: row.candidate_name,
      vacancyNumber: formatVacancyNumber(BigInt(row.vacancy_number)),
      vacancyTitle: row.vacancy_title,
      state: polygraphState(
        {
          status: row.status,
          scheduledAt: row.scheduled_at ? new Date(row.scheduled_at) : null,
        },
        ctx.clock,
        true,
      ),
      scheduledAt: row.scheduled_at
        ? new Date(row.scheduled_at).toISOString()
        : null,
      hrName: row.hr_name,
    })),
    nextCursor: rows.length > POLYGRAPH_QUEUE_PAGE ? page.at(-1)!.cursor : null,
    emptyReason:
      query.cursor || page.length ? null : await emptyReason(ctx.db, scopes),
  };
}
