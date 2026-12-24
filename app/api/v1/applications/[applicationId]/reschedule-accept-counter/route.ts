import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { rescheduleAcceptCounterSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { acceptRescheduleCounter } from '@/server/services/application-reschedule';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/reschedule-accept-counter',
    operationId: 'acceptTlRescheduleCounter',
    permission: 'application.read',
    requireGrant: 'application.interview.reschedule_request',
    idempotent: true,
    summary:
      'Accept one slot of the counter-proposal (RESCH-02). Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin and the Team Lead of the application. 400 for a malformed body or `invalid_slot`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `NO_RESCHEDULE_PENDING`, `SLOT_IN_PAST`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: rescheduleAcceptCounterSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    acceptRescheduleCounter(ctx, params.applicationId, body, idempotencyKey),
);
