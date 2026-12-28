import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { firstDayNoShowSchema } from '@/lib/schemas/probation-first-day';
import { defineRoute } from '@/server/http/route';
import { recordFirstDayNoShow } from '@/server/services/first-day-no-show';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/first-day/no-show',
    operationId: 'recordFirstDayNoShow',
    permission: 'application.read',
    requireGrant: 'application.reject.hr',
    idempotent: true,
    summary:
      'Record that the candidate did not come on the first day: `OFFER` to `REJECTED` with `FIRST_DAY_NO_SHOW`; the accepted offer stays and nothing is routed (PROB-01). Admin, Head HR, HR and Head Recruiter, from the planned first day. Reversible with `undo-close`. 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `OFFER_NOT_ACCEPTED`, `FIRST_DAY_NOT_REACHED`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: firstDayNoShowSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    recordFirstDayNoShow(ctx, params.applicationId, body, idempotencyKey),
);
