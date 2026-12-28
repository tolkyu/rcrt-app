import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { failProbationSchema } from '@/lib/schemas/probation-close';
import { defineRoute } from '@/server/http/route';
import { failProbation } from '@/server/services/probation-close';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/probation/fail',
    operationId: 'failProbation',
    permission: 'application.read',
    requireGrant: 'probation.fail',
    idempotent: true,
    summary:
      'Fail the probation; `PROBATION` → `PROBATION_FAILED` (PROB-04). Admin, Head HR and the Team Lead of the application up to the end date; after it only Admin with a comment (409 `PROBATION_ENDED` for others) and the end date is recorded. The place is freed; the vacancy status does not change and no routing starts. 400 `unknown_reason`, 400 `COMMENT_REQUIRED` for `OTHER` or after the end; 403 without the grant on this application; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: failProbationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    failProbation(ctx, params.applicationId, body, idempotencyKey),
);
