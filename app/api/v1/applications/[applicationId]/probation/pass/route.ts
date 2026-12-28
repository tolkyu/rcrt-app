import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { passProbationSchema } from '@/lib/schemas/probation-close';
import { defineRoute } from '@/server/http/route';
import { passProbation } from '@/server/services/probation-close';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/probation/pass',
    operationId: 'passProbation',
    permission: 'application.read',
    requireGrant: ['probation.pass', 'probation.pass.override'],
    idempotent: true,
    summary:
      'Pass the probation; `PROBATION` → `PROBATION_PASSED` (PROB-02, PROB-03). Admin, Head HR and the Team Lead of the application; works at every vacancy status. The server reads override from the dates: before day 31 (a 30-day term: before the day after the end) only Admin and Head HR may pass, with a comment; 409 `PROBATION_MIN_30_DAYS` for others, 400 `COMMENT_REQUIRED` without the comment. A late pass keeps the planned end as the end date. 403 without the grant on this application; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: passProbationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    passProbation(ctx, params.applicationId, body, idempotencyKey),
);
