import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { reviewPolygraphSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { reviewPolygraph } from '@/server/services/polygraph-review';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/review',
    operationId: 'reviewPolygraph',
    permission: 'application.read',
    requireGrant: 'polygraph.review',
    idempotent: true,
    summary:
      'Confirm or refuse the recorded result (POLY-05, T14). Admin and Head HR of the vertical, also for their own record. `CONFIRM` of a passed result moves the application to «Офер»; a confirmed failed result and `NOT_CONFIRM` (comment required) keep «Поліграф». 400 field errors; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN` (pass only), `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: reviewPolygraphSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    reviewPolygraph(ctx, params.applicationId, body, idempotencyKey),
);
