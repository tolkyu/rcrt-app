import {
  applicationIdParamsSchema,
  applicationSchema,
  submitToTeamLeadSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { submitToTeamLead } from '@/server/services/application-transition-screening';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/submit-to-tl',
    operationId: 'submitToTeamLead',
    permission: 'application.read',
    requireGrant: 'application.move.submitted_to_tl',
    idempotent: true,
    summary:
      'Submit to the Team Lead (PIPE-01, PIPE-04, transition T05 `IN_WORK → SUBMITTED_TO_TL`): Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Completes the screening interview with the Meet link (from the body, else the stored one), freezes the vacancy Team Lead on the application, sets `tl_decision = PENDING` and the reminder dates (+2 and +4 working days, Kyiv), moves the stage counters and writes `application.stage_changed {via: SUBMIT_TO_TL}` and `interview.completed` (notes and summary only in the purgeable side row). 400 for a malformed body, Meet link or empty notes; 403 without the grant or for a reader who is not the owner (a Team Lead always gets 403); 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION` at any stage other than `IN_WORK`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `VACANCY_HAS_NO_TEAM_LEAD`, `MEET_LINK_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: submitToTeamLeadSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    submitToTeamLead(ctx, params.applicationId, body, idempotencyKey),
);
