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
    requireGrant: 'application.reject.recruiting',
    idempotent: true,
    summary:
      'Close a mistaken application at `NEW` with a reason (CAND-03, transition T23 `NEW → REJECTED`, D142): Admin, Head Recruiter of the vertical and the Recruiter who owns the application (a sourcer who is not the owner reads it but gets 403). Stores `closed_at`, `closed_by` and the reason, bumps `version`, decrements the vacancy `NEW` counter in the same transaction, writes `application.stage_changed {from, to, reasonCode}` (the comment only in the purgeable side row) and an audit row. 400 `unknown_reason` for a missing or inactive code, 400 `required` on `comment` for a reason that needs one (`OTHER`); 403 without the grant or for a reader who is not the owner; 404 for an application the caller cannot read, whatever the version; 409 `STALE_STATE` when `expectedVersion` differs (also for the loser of two simultaneous closes), `INVALID_TRANSITION` at any stage other than `NEW`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: rejectApplicationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    rejectApplication(ctx, params.applicationId, body, idempotencyKey),
);
