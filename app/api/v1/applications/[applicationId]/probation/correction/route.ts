import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { correctProbationSchema } from '@/lib/schemas/probation-correct';
import { defineRoute } from '@/server/http/route';
import { correctProbation } from '@/server/services/probation-correct';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/probation/correction',
    operationId: 'correctProbation',
    permission: 'application.read',
    requireGrant: 'probation.correct',
    idempotent: true,
    summary:
      'Move the start date of a running probation earlier (PROB-05, D282). Admin with two-factor only (401 `MFA_REQUIRED` at aal1); the planned end moves with it, the term and the stage do not change; works at every vacancy status. 409 `PROBATION_EXTENSION_FORBIDDEN` for a later date; 400 `NOTHING_CHANGED`, `DATE_BEFORE_ACCEPTANCE` (with an accepted offer) or `DATE_BEFORE_APPLICATION` (without one) on `body.startDate`, `COMMENT_REQUIRED` on `body.comment`; 403 for every other role; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION` (not on probation), `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: correctProbationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    correctProbation(ctx, params.applicationId, body, idempotencyKey),
);
