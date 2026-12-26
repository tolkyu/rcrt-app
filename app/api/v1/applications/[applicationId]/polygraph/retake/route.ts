import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { retakePolygraphSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { retakePolygraph } from '@/server/services/polygraph-retake';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/retake',
    operationId: 'retakePolygraph',
    permission: 'application.read',
    requireGrant: 'polygraph.review',
    idempotent: true,
    summary:
      'Order another polygraph after a failed or not confirmed attempt (POLY-05, T14c). Admin and Head HR; creates the next attempt as assigned to the chosen HR; earlier attempts stay unchanged. 400 field errors (`not_eligible`); 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: retakePolygraphSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    retakePolygraph(ctx, params.applicationId, body, idempotencyKey),
);
