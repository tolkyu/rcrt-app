import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { polygraphNoShowSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { recordPolygraphNoShow } from '@/server/services/polygraph-no-show';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/no-show',
    operationId: 'recordPolygraphNoShow',
    permission: 'application.read',
    requireGrant: 'polygraph.no_show.record',
    idempotent: true,
    summary:
      'Record that the candidate did not come to a polygraph whose start has passed (POLY-02, T12b). Admin, Head HR and any HR of the vertical; a comment is required. The stage does not change. 400 field errors; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `POLYGRAPH_NOT_STARTED`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: polygraphNoShowSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    recordPolygraphNoShow(ctx, params.applicationId, body, idempotencyKey),
);
