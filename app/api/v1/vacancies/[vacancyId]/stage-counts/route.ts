import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import { vacancyStageCountsSchema } from '@/lib/schemas/vacancy-application';
import { defineRoute } from '@/server/http/route';
import { getVacancyStageCounts } from '@/server/services/vacancy-application';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/stage-counts',
    operationId: 'getVacancyStageCounts',
    permission: 'vacancy.read',
    summary: 'Count only visible vacancy applications by canonical stage',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    response: vacancyStageCountsSchema,
    errors: [404],
  },
  (ctx, { params }) => getVacancyStageCounts(ctx, params.vacancyId),
);
