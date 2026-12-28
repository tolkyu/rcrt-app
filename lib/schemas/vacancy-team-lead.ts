import { z } from 'zod';
import { uuid } from './uuid';
import { expectedVersion } from './vacancy';

export const setVacancyTeamLeadSchema = z
  .object({ teamLeadId: uuid.nullable(), expectedVersion })
  .strict()
  .meta({
    id: 'SetVacancyTeamLead',
    description:
      'Assigns, changes or removes the Team Lead of an OPEN or ON_HOLD vacancy, or of a FILLED or CANCELLED one with people at PROBATION (D189, D286); needs `vacancy.team_lead.set`. A non-null target must be an active, invited Team Lead of the vacancy vertical (D122), else 400 `invalid_team_lead`. Changing is blocked by active applications from SUBMITTED_TO_TL to OFFER (409 `TEAM_LEAD_CHANGE_BLOCKED`); removal requires zero active applications (409 `TEAM_LEAD_REMOVE_BLOCKED`). Active NEW, IN_WORK and PROBATION applications move to the new Team Lead. 409 `VACANCY_CLOSED` for any other status, 409 `STALE_STATE` on stale `expectedVersion`; the same target writes nothing and answers 200.',
  });
export type SetVacancyTeamLeadInput = z.input<typeof setVacancyTeamLeadSchema>;
