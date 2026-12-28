import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { confirmFirstDaySchema } from '@/lib/schemas/probation-first-day';
import { defineRoute } from '@/server/http/route';
import { confirmFirstDay } from '@/server/services/probation-first-day';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/first-day',
    operationId: 'confirmFirstDay',
    permission: 'application.read',
    requireGrant: 'application.move.probation',
    idempotent: true,
    summary:
      'Confirm the first working day and start the probation: `OFFER` to `PROBATION` (PROB-01). Admin, Head HR and HR. 400 field errors `DATE_IN_FUTURE`, `DATE_BEFORE_ACCEPTANCE`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `OFFER_NOT_ACCEPTED`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    body: confirmFirstDaySchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    confirmFirstDay(ctx, params.applicationId, body, idempotencyKey),
);
