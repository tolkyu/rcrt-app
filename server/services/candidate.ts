import { parseCandidateSearch } from '../../lib/candidate-search';
import {
  CANDIDATE_PAGE_SIZE,
  type CandidateFilterOptions,
  type CandidateFilters,
  type CandidateListItem,
  type CandidateListQuery,
  type CandidatePage,
  type CandidateSearchBody,
} from '../../lib/schemas/candidate';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { requirePermission } from '../authz/can';
import {
  candidateListScopes,
  candidateSearchWhere,
  candidateVerticalOptionsWhere,
  canSeeCandidatePool,
} from '../authz/candidate-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { stageEntryProgress } from '../domain/probation/stage-entry';
import { ValidationError } from '../http/errors';
import {
  listCandidateOwners,
  listCandidates,
  listCandidateVacancies,
  type CandidateListRow,
} from '../repositories/candidate';
import { listVerticals } from '../repositories/vertical';
import {
  openCandidateCursor,
  sealCandidateCursor,
} from '../security/candidate-cursor';
import { consumeSearchRateLimit } from '../security/rate-limit';
import type { SQL } from 'drizzle-orm';

function present(
  ctx: RequestContext,
  row: CandidateListRow,
): CandidateListItem {
  return {
    id: row.id,
    publicNo: row.publicNo,
    fullName: row.fullName,
    currentTitle: row.currentTitle,
    currentCompany: row.currentCompany,
    owner: row.owner,
    sourceChannel: row.sourceChannel,
    tags: row.tags,
    applications: row.applications.map((app) => ({
      id: app.id,
      stage: app.stage,
      vacancy: {
        id: app.vacancy.id,
        number: formatVacancyNumber(BigInt(app.vacancy.publicNo)),
        title: app.vacancy.title,
      },
      ...(app.stage === 'PROBATION'
        ? {
            probation: stageEntryProgress(
              { startedAt: app.stageEnteredAt, lengthDays: app.probationDays },
              ctx.clock,
            ),
          }
        : {}),
    })),
    lastActivityAt: row.lastActivityAt.toISOString(),
    ...(row.status === null ? {} : { status: row.status }),
  };
}

async function readPage(
  ctx: RequestContext,
  filters: CandidateFilters,
  cursorText: string | undefined,
  cursorPath: string,
  search: SQL | null,
): Promise<CandidatePage> {
  if (filters.poolOnly && !canSeeCandidatePool(ctx.auth))
    throw new ValidationError([{ path: 'poolOnly', code: 'not_available' }]);
  const secret = rateLimitSecret();
  const cursor = cursorText ? openCandidateCursor(cursorText, secret) : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: cursorPath, code: 'custom' }]);
  const rows = await listCandidates(ctx.db, {
    scopes: candidateListScopes(ctx.auth),
    filters,
    search,
    cursor,
    limit: CANDIDATE_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, CANDIDATE_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((row) => present(ctx, row)),
    nextCursor:
      rows.length > CANDIDATE_PAGE_SIZE && last
        ? sealCandidateCursor(
            { lastActivityAt: last.sortAt, id: last.id },
            secret,
          )
        : null,
  };
}

export async function listCandidatePage(
  ctx: RequestContext,
  { cursor, ...filters }: CandidateListQuery,
): Promise<CandidatePage> {
  requirePermission(ctx.auth, 'candidate.read');
  return readPage(ctx, filters, cursor, 'query.cursor', null);
}

/** `q` lives only in this call: never logged, echoed or put in a URL (B-6). A phone query without a contacts grant matches nothing and reads nothing. */
export async function searchCandidatePage(
  ctx: RequestContext,
  { q, filters, cursor }: CandidateSearchBody,
): Promise<CandidatePage> {
  requirePermission(ctx.auth, 'candidate.read');
  await consumeSearchRateLimit(ctx, rateLimitSecret());
  const parsed = parseCandidateSearch(q);
  if (parsed.kind === 'TOO_SHORT')
    throw new ValidationError(
      [{ path: 'body.q', code: 'too_short' }],
      'SEARCH_QUERY_TOO_SHORT',
    );
  const search = candidateSearchWhere(ctx.auth, parsed);
  if (search === null) return { items: [], nextCursor: null };
  return readPage(ctx, filters, cursor, 'body.cursor', search);
}

export async function getCandidateFilterOptions(
  ctx: RequestContext,
): Promise<CandidateFilterOptions> {
  requirePermission(ctx.auth, 'candidate.read');
  const scopes = candidateListScopes(ctx.auth);
  const [verticals, owners, vacancies] = await Promise.all([
    listVerticals(ctx.db, candidateVerticalOptionsWhere(ctx.auth)),
    listCandidateOwners(ctx.db, scopes),
    listCandidateVacancies(ctx.db, scopes),
  ]);
  return {
    verticals,
    owners,
    vacancies: vacancies.map(({ publicNo, ...vacancy }) => ({
      ...vacancy,
      number: formatVacancyNumber(BigInt(publicNo)),
    })),
  };
}
