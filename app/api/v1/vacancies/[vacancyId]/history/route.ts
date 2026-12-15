import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import {
  vacancyHistoryPageSchema,
  vacancyHistoryQuerySchema,
} from '@/lib/schemas/vacancy-history-page';
import { defineRoute } from '@/server/http/route';
import { listVacancyHistoryPage } from '@/server/services/vacancy-history';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/history',
    operationId: 'getVacancyHistory',
    permission: 'vacancy.read',
    summary:
      'Vacancy timeline, newest first, 30 per page: vacancy events and events of the applications the caller may open. A vacancy the caller may not open is 404 for every cursor',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    query: vacancyHistoryQuerySchema,
    response: vacancyHistoryPageSchema,
    errors: [404],
  },
  (ctx, { params, query }) =>
    listVacancyHistoryPage(ctx, params.vacancyId, query),
);
