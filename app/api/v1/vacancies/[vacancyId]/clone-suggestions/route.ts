import {
  cloneSuggestionPageSchema,
  cloneSuggestionQuerySchema,
} from '@/lib/schemas/clone-suggestion';
import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import { defineRoute } from '@/server/http/route';
import { listCloneSuggestions } from '@/server/services/clone-suggestion';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/clone-suggestions',
    operationId: 'listCloneSuggestions',
    permission: 'vacancy.read',
    summary:
      'Good rejected candidates of the source of a cloned vacancy that the caller may add (VAC-05, D192): 20 per page, newest rejection date (Europe/Kyiv) first, then name. A vacancy that is not a clone, or whose source is deleted, gives an empty page. 404 for a vacancy the caller cannot read; 403 when the caller may read but not add; 409 `VACANCY_NOT_OPEN` for a filled or cancelled vacancy. Adding uses `POST /applications`',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    query: cloneSuggestionQuerySchema,
    response: cloneSuggestionPageSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params, query }) =>
    listCloneSuggestions(ctx, params.vacancyId, query),
);
