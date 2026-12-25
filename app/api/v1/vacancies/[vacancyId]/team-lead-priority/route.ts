import {
  setVacancyTeamLeadPrioritySchema,
  vacancyDetailSchema,
  vacancyIdParamsSchema,
} from '@/lib/schemas/vacancy';
import { defineRoute } from '@/server/http/route';
import { setVacancyTeamLeadPriority } from '@/server/services/vacancy-priority-override';

export const dynamic = 'force-dynamic';
export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/vacancies/{vacancyId}/team-lead-priority',
    operationId: 'setVacancyTeamLeadPriority',
    permission: 'vacancy.read',
    summary:
      'Set or clear (`null`) the Team Lead priority of one vacancy, 0 is first, at the `expectedVersion` the caller last saw. Admin with aal2 only: other callers get 403, an Admin without the second factor gets 401 `MFA_REQUIRED`, an unreadable vacancy is 404. 409 `VACANCY_NOT_OPEN` for a draft, `VACANCY_CLOSED` for a filled or cancelled vacancy, `VACANCY_WITHOUT_TEAM_LEAD` without a Team Lead, `STALE_STATE` on a stale version; the value already stored writes nothing and answers 200',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    body: setVacancyTeamLeadPrioritySchema,
    response: vacancyDetailSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) =>
    setVacancyTeamLeadPriority(ctx, params.vacancyId, body),
);
