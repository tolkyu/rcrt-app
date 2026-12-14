import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import {
  vacancyApplicationPageSchema,
  vacancyApplicationQuerySchema,
} from '@/lib/schemas/vacancy-application';
import { defineRoute } from '@/server/http/route';
import { listVacancyApplicationPage } from '@/server/services/vacancy-application';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/applications',
    operationId: 'listVacancyApplications',
    permission: 'vacancy.read',
    summary: 'List visible vacancy applications without contact fields',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    query: vacancyApplicationQuerySchema,
    response: vacancyApplicationPageSchema,
    errors: [404],
  },
  (ctx, { params, query }) =>
    listVacancyApplicationPage(ctx, params.vacancyId, query),
);
