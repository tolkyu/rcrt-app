import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { rejectAfterPolygraphSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { rejectAfterPolygraph } from '@/server/services/polygraph-reject';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/reject',
    operationId: 'rejectAfterPolygraph',
    permission: 'application.read',
    requireGrant: 'polygraph.review',
    idempotent: true,
    summary:
      'Reject after a failed or not confirmed polygraph (POLY-05, T14d, D245). Admin and Head HR; any active reason of the reject form and `POLYGRAPH_FAILED`, which only this route accepts; the comment is required; no routing (ROUTE-05). 400 field errors (`unknown_reason`); 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: rejectAfterPolygraphSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    rejectAfterPolygraph(ctx, params.applicationId, body, idempotencyKey),
);
