import {
  applicationIdParamsSchema,
  applicationSchema,
  withdrawApplicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { withdrawApplication } from '@/server/services/application-close';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/withdraw',
    operationId: 'withdrawApplication',
    permission: 'application.read',
    requireGrant: 'application.withdraw',
    idempotent: true,
    summary:
      'Withdraw an application at `NEW`, `IN_WORK`, `SUBMITTED_TO_TL`, `TL_INTERVIEW`, `POLYGRAPH` or `OFFER` (CAND-03, PIPE-02, transition T24 `→ WITHDRAWN`, D178): same rules, order of checks and effects as reject (an open polygraph attempt is cancelled), without a reason code; the optional `comment` is kept only in the purgeable side row of `application.stage_changed {from, to}`. At `OFFER` the grant rules are those of the other stages. 403 without the grant or for a reader who is not the owner (a Head Recruiter of the vertical and an Admin may withdraw at any of these stages); 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION` at any other stage, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: withdrawApplicationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    withdrawApplication(ctx, params.applicationId, body, idempotencyKey),
);
