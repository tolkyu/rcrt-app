import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { returnPolygraphResultSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { returnPolygraphResult } from '@/server/services/polygraph-return';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/return',
    operationId: 'returnPolygraphResult',
    permission: 'application.read',
    requireGrant: 'polygraph.review',
    idempotent: true,
    summary:
      'Return a result that waits for review to HR for correction, with a required comment (POLY-05, D254, T14e). Admin and Head HR of the vertical. Same attempt and session; every revision and file stays. Allowed on every vacancy status. HR saves a corrected result with `recordPolygraphResult`. 400 field errors; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: returnPolygraphResultSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    returnPolygraphResult(ctx, params.applicationId, body, idempotencyKey),
);
