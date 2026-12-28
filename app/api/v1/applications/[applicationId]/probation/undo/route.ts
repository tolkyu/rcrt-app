import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { undoProbationSchema } from '@/lib/schemas/probation-correct';
import { defineRoute } from '@/server/http/route';
import { undoProbation } from '@/server/services/probation-undo';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/probation/undo',
    operationId: 'undoProbation',
    permission: 'application.read',
    requireGrant: 'probation.undo',
    idempotent: true,
    summary:
      'Undo a passed or failed probation; back to `PROBATION` with the same dates (PROB-05, D283). Admin with two-factor only (401 `MFA_REQUIRED` at aal1), within 7 Kyiv days of the close. Clears the closure and gives the current Team Lead of the vacancy; the vacancy status is not required. 400 `COMMENT_REQUIRED`; 403 for every other role; 404 for an application the caller cannot read (also a deleted candidate); 409 `STALE_STATE`, `INVALID_TRANSITION`, `UNDO_WINDOW_EXPIRED`, `ACTIVE_APPLICATION_IN_GROUP`, `VACANCY_HAS_NO_TEAM_LEAD`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: undoProbationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    undoProbation(ctx, params.applicationId, body, idempotencyKey),
);
