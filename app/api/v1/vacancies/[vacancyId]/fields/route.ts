import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import {
  updatePublishedVacancySchema,
  publishedVacancyUpdatedSchema,
} from '@/lib/schemas/vacancy-published-edit';
import { defineRoute } from '@/server/http/route';
import { updatePublishedVacancy } from '@/server/services/vacancy-published-edit';

export const dynamic = 'force-dynamic';
export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/vacancies/{vacancyId}/fields',
    operationId: 'updatePublishedVacancyFields',
    permission: 'vacancy.read',
    summary:
      'Update authorized operational fields of an OPEN/ON_HOLD published vacancy. Fresh field grants precede status/version and merged validation. Private drafts remain hidden; a current no-op writes no history. Existing draft/content PATCH contracts are unchanged.',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    body: updatePublishedVacancySchema,
    response: publishedVacancyUpdatedSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) =>
    updatePublishedVacancy(ctx, params.vacancyId, body),
);
