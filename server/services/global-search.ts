import { parseCandidateSearch } from '../../lib/candidate-search';
import {
  GLOBAL_SEARCH_LIMIT,
  type GlobalSearchBody,
  type GlobalSearchResult,
} from '../../lib/schemas/global-search';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateReadWhere,
  candidateSearchWhere,
} from '../authz/candidate-scope';
import { vacancyListWhere } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import { ValidationError } from '../http/errors';
import { listPaletteCandidates } from '../repositories/candidate';
import { paletteVacanciesQuery } from '../repositories/vacancy';
import { consumeSearchRateLimit } from '../security/rate-limit';

export async function searchEverywhere(
  ctx: RequestContext,
  { q }: GlobalSearchBody,
): Promise<GlobalSearchResult> {
  const readsCandidates = hasAnyGrant(ctx.auth, 'candidate.read');
  const readsVacancies = hasAnyGrant(ctx.auth, 'vacancy.read');
  if (!readsCandidates && !readsVacancies)
    requirePermission(ctx.auth, 'candidate.read');
  await consumeSearchRateLimit(ctx, rateLimitSecret());
  const parsed = parseCandidateSearch(q);
  if (parsed.kind === 'TOO_SHORT')
    throw new ValidationError(
      [{ path: 'body.q', code: 'too_short' }],
      'SEARCH_QUERY_TOO_SHORT',
    );
  const candidateSearch = readsCandidates
    ? candidateSearchWhere(ctx.auth, parsed)
    : null;
  const [candidates, vacancies] = await Promise.all([
    candidateSearch
      ? listPaletteCandidates(ctx.db, {
          scope: candidateReadWhere(ctx.auth),
          search: candidateSearch,
          nameText: parsed.kind === 'TEXT' ? parsed.text : null,
          limit: GLOBAL_SEARCH_LIMIT,
        })
      : [],
    readsVacancies && parsed.kind === 'TEXT'
      ? paletteVacanciesQuery(ctx.db, {
          scope: vacancyListWhere(ctx.auth),
          q,
          limit: GLOBAL_SEARCH_LIMIT,
        })
      : [],
  ]);
  return {
    candidates: candidates.flatMap(({ fullName, ...rest }) =>
      fullName === null ? [] : [{ ...rest, fullName }],
    ),
    vacancies: vacancies.map(({ publicNo, ...vacancy }) => ({
      ...vacancy,
      number: formatVacancyNumber(BigInt(publicNo)),
    })),
  };
}
