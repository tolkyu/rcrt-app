import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { schedulePolygraphSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { schedulePolygraph } from '@/server/services/polygraph-schedule';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/schedule',
    operationId: 'schedulePolygraph',
    permission: 'application.read',
    requireGrant: 'polygraph.schedule',
    idempotent: true,
    summary:
      'Schedule the polygraph or set a new date or place (POLY-02, D248). Admin, Head HR and any HR of the vertical; needs an assigned HR and, before the start, a future time. A first date needs an `OPEN` vacancy; a new date works unless the vacancy is cancelled. 400 field errors, `time_in_past`, `nothing_changed`, or `not_eligible` for an unknown place; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `POLYGRAPH_NOT_ASSIGNED`, `POLYGRAPH_STARTED`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: schedulePolygraphSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    schedulePolygraph(ctx, params.applicationId, body, idempotencyKey),
);
