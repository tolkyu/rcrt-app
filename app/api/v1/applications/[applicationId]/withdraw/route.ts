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
      'Close a mistaken application at `NEW` as a withdrawal (CAND-03, transition T24 `NEW → WITHDRAWN`, D142): same rules, order of checks and effects as reject, without a reason code; the optional `comment` is kept only in the purgeable side row of `application.stage_changed {from, to}`. 403 without the grant or for a reader who is not the owner; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION` at any stage other than `NEW`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: withdrawApplicationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    withdrawApplication(ctx, params.applicationId, body, idempotencyKey),
);
