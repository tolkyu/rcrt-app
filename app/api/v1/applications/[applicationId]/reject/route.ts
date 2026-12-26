import {
  applicationIdParamsSchema,
  applicationSchema,
  rejectApplicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { rejectApplication } from '@/server/services/application-close';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/reject',
    operationId: 'rejectApplication',
    permission: 'application.read',
    requireGrant: ['application.reject.recruiting', 'application.reject.hr'],
    idempotent: true,
    summary:
      'Reject an application at `NEW`, `IN_WORK`, `SUBMITTED_TO_TL`, `TL_INTERVIEW`, `POLYGRAPH` or `OFFER` with a reason (CAND-03, PIPE-02, transition T23 `→ REJECTED`, D178): Admin, Head Recruiter of the vertical and the Recruiter who owns the application (a sourcer who is not the owner reads it but gets 403); at `POLYGRAPH` and `OFFER` instead Admin, Head Recruiter, Head HR and HR of the vertical (`application.reject.hr`); allowed while the vacancy is `ON_HOLD`, `FILLED` or `CANCELLED`. Stores `closed_at`, `closed_by`, `closed_from_stage` and the reason, bumps `version`, moves the vacancy stage counters in the same transaction, cancels the open interview and closes its open reschedule request, cancels an open polygraph attempt (`polygraph.cancelled`; a decided attempt stays), writes `application.stage_changed {from, to, reasonCode}` (the comment only in the purgeable side row) and an audit row. 400 `unknown_reason` for a missing, inactive or system code, 400 `required` on `comment` for a reason that needs one (`OTHER`); 403 without the grant or for a reader who is not the owner; 404 for an application the caller cannot read, whatever the version; 409 `STALE_STATE` when `expectedVersion` differs (also for the loser of two simultaneous writes), `INVALID_TRANSITION` at any other stage, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: rejectApplicationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    rejectApplication(ctx, params.applicationId, body, idempotencyKey),
);
