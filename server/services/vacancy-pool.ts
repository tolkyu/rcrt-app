import type { SQL } from 'drizzle-orm';
import { parseCandidateSearch } from '../../lib/candidate-search';
import {
  VACANCY_POOL_PAGE_SIZE,
  type VacancyPoolBody,
  type VacancyPoolPage,
} from '../../lib/schemas/vacancy-pool';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
  candidateSearchWhere,
} from '../authz/candidate-scope';
import { vacancyReadWhere, vacancyWorkWhere } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { findAddTarget } from '../repositories/application';
import { listVacancyPoolCandidates } from '../repositories/vacancy-pool';
import {
  openCandidateCursor,
  sealCandidateCursor,
} from '../security/candidate-cursor';
import { consumeSearchRateLimit } from '../security/rate-limit';
import { mayAddToVacancy } from './shared/vacancy-add-access';

export async function listVacancyPoolPage(
  ctx: RequestContext,
  rawId: string,
  { q, cursor: cursorText }: VacancyPoolBody,
): Promise<VacancyPoolPage> {
  requirePermission(ctx.auth, 'vacancy.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const target = await findAddTarget(ctx.db, vacancyReadWhere(ctx.auth), id);
  if (!target) throw new NotFoundError();
  if (
    !hasAnyGrant(ctx.auth, 'application.create') ||
    !(await mayAddToVacancy(
      ctx.db,
      ctx.auth,
      target,
      vacancyWorkWhere(ctx.auth),
    ))
  )
    throw new ForbiddenError();
  if (target.status !== 'OPEN') throw new ConflictError('VACANCY_NOT_OPEN');
  const secret = rateLimitSecret();
  let search: SQL | null = null;
  if (q) {
    await consumeSearchRateLimit(ctx, secret);
    const parsed = parseCandidateSearch(q);
    if (parsed.kind === 'TOO_SHORT')
      throw new ValidationError(
        [{ path: 'body.q', code: 'too_short' }],
        'SEARCH_QUERY_TOO_SHORT',
      );
    search = candidateSearchWhere(ctx.auth, parsed);
    if (search === null) return { items: [], nextCursor: null };
  }
  const cursor = cursorText ? openCandidateCursor(cursorText, secret) : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'body.cursor', code: 'custom' }]);
  const rows = await listVacancyPoolCandidates(ctx.db, {
    verticalId: target.verticalId,
    readable: candidateReadWhere(ctx.auth),
    poolVisible: candidatePoolVisibleWhere(ctx.auth),
    search,
    cursor,
    limit: VACANCY_POOL_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, VACANCY_POOL_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      ...row,
      lastActivityAt: row.lastActivityAt.toISOString(),
    })),
    nextCursor:
      rows.length > VACANCY_POOL_PAGE_SIZE && last
        ? sealCandidateCursor(
            { lastActivityAt: last.lastActivityAt, id: last.id },
            secret,
          )
        : null,
  };
}
