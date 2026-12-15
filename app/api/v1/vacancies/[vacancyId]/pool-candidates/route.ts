import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import {
  vacancyPoolBodySchema,
  vacancyPoolPageSchema,
} from '@/lib/schemas/vacancy-pool';
import { defineRoute } from '@/server/http/route';
import { listVacancyPoolPage } from '@/server/services/vacancy-pool';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/vacancies/{vacancyId}/pool-candidates',
    operationId: 'listVacancyPoolCandidates',
    permission: 'vacancy.read',
    summary:
      'List the talent-pool candidates the caller may add to this vacancy (CAND-03, D160): same vertical, in the caller’s pool scope, no active application, latest application not a passed probation; 20 per page, newest activity first. The optional search text travels in the body, never in a URL; 400 `SEARCH_QUERY_TOO_SHORT` below 3 characters (5 digits for a phone); 429 after 120 searches per user per minute. 404 for a vacancy the caller cannot read; 403 when the caller may read but not add; 409 `VACANCY_NOT_OPEN`',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    body: vacancyPoolBodySchema,
    response: vacancyPoolPageSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) => listVacancyPoolPage(ctx, params.vacancyId, body),
);
