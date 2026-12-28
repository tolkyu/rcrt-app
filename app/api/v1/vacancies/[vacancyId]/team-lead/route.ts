import {
  vacancyDetailSchema,
  vacancyIdParamsSchema,
} from '@/lib/schemas/vacancy';
import { setVacancyTeamLeadSchema } from '@/lib/schemas/vacancy-team-lead';
import { defineRoute } from '@/server/http/route';
import { setVacancyTeamLead } from '@/server/services/vacancy-team-lead-set';

export const dynamic = 'force-dynamic';
export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/vacancies/{vacancyId}/team-lead',
    operationId: 'setVacancyTeamLead',
    permission: 'vacancy.read',
    requireGrant: 'vacancy.team_lead.set',
    summary:
      'Assign, change or remove a vacancy Team Lead at the expectedVersion last seen (D189). Needs vacancy.team_lead.set for the vertical (Head Recruiter, Admin with aal2): no grant is 403 and an unreadable vacancy is 404. A non-null target must be an active, invited Team Lead of the same vertical (D122), else 400 invalid_team_lead. 409 VACANCY_CLOSED outside OPEN/ON_HOLD, except FILLED/CANCELLED with people at PROBATION (D286); 409 TEAM_LEAD_CHANGE_BLOCKED when an active application is between SUBMITTED_TO_TL and OFFER; 409 TEAM_LEAD_REMOVE_BLOCKED when removing with any active application; 409 STALE_STATE on stale version. Active NEW/IN_WORK/PROBATION applications move to the new Team Lead. The same target, including null, writes nothing and answers 200. Null-to-Team-Lead emits vacancy.team_lead_assigned; other actual changes emit vacancy.team_lead_changed.',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    body: setVacancyTeamLeadSchema,
    response: vacancyDetailSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) => setVacancyTeamLead(ctx, params.vacancyId, body),
);
