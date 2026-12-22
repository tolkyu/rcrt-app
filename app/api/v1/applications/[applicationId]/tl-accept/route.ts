import {
  acceptByTeamLeadSchema,
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { acceptByTeamLead } from '@/server/services/application-tl-decision';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/tl-accept',
    operationId: 'acceptByTeamLead',
    permission: 'application.read',
    idempotent: true,
    summary:
      'Record the Team Lead acceptance (PIPE-07, PIPE-08, transition T06, stage stays `SUBMITTED_TO_TL`): the Team Lead of the application (`application.tl_decision`), or the owning Recruiter, a Head Recruiter of the vertical or an Admin on behalf of the Team Lead (`application.tl_decision.on_behalf`; `onBehalf` is true whenever the caller is not the application Team Lead). Sets `tl_decision = ACCEPTED`, who and when, clears both reminder dates and writes `application.tl_accepted {onBehalf}` and an audit row `application.tl_accepted`. The vacancy must be `OPEN`. 403 without a grant or for a reader who may not decide (a Recruiter who only sourced the candidate, HR, Head HR); 404 for an application the caller cannot read (also a Team Lead of another application, and an application the Team Lead has not yet reached); 409 `STALE_STATE`, `INVALID_TRANSITION` at any stage other than `SUBMITTED_TO_TL`, `TL_DECISION_NOT_PENDING`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: acceptByTeamLeadSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    acceptByTeamLead(ctx, params.applicationId, body, idempotencyKey),
);
