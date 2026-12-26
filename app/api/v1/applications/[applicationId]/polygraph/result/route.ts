import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { polygraphResultSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { recordPolygraphResult } from '@/server/services/polygraph-result';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/result',
    operationId: 'recordPolygraphResult',
    permission: 'application.read',
    requireGrant: 'polygraph.result.record',
    idempotent: true,
    summary:
      'Record the polygraph result with its PDF conclusion (POLY-03, T13). Admin, Head HR and any HR of the vertical; the session start has passed; outcome and comment are required; `fileId` is a completed upload of this attempt by the caller. After a return (D254) the same call stores a corrected revision and `fileId` is optional: without it the previous file stays; earlier revisions and files are kept. The attempt then waits for review and the stage does not change. 400 field errors (`FILE_REQUIRED`); 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `POLYGRAPH_NOT_STARTED`, `FILE_NOT_READY`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: polygraphResultSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    recordPolygraphResult(ctx, params.applicationId, body, idempotencyKey),
);
