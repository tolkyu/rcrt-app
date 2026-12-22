import {
  applicationIdParamsSchema,
  applicationSchema,
  declineByTeamLeadSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { declineByTeamLead } from '@/server/services/application-tl-decision';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/tl-decline',
    operationId: 'declineByTeamLead',
    permission: 'application.read',
    idempotent: true,
    summary:
      'Record the Team Lead decline (PIPE-07, PIPE-08, transition T07 `SUBMITTED_TO_TL → REJECTED`): the Team Lead of the application, or the owning Recruiter, a Head Recruiter of the vertical or an Admin on behalf of the Team Lead. The reason is one of `TL_DECLINED_PROFILE`, `SALARY_MISMATCH`, `OTHER` (`OTHER` requires a comment; the comment is kept only in the purgeable side row). Closes the application at once, writes `closed_from_stage`, `tl_rejected_at` and `handover_due_at = now + 5 s` (the hand-over runs through `POST /applications/{id}/handover` or the cron), moves the stage counters and writes `application.stage_changed {via: TL_DECLINE, onBehalf, reasonCode}` and an audit row. No routing runs in 3.1. Allowed while the vacancy is `ON_HOLD`. 400 for an unknown reason or a missing comment; 403 without a grant or for a reader who may not decide; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `TL_DECISION_NOT_PENDING`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: declineByTeamLeadSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    declineByTeamLead(ctx, params.applicationId, body, idempotencyKey),
);
