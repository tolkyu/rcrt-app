import { applicationSchema } from '@/lib/schemas/application';
import { submitToPositionSchema } from '@/lib/schemas/routing-submit';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { submitToPosition } from '@/server/services/application-submit-position';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/submit-to-position',
    operationId: 'submitToPosition',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.create'),
    idempotent: true,
    summary:
      '«Подати на посаду» (ROUTE-02, ROUTE-06, transition T02): a new application at `NEW` with source `POSITION` on the vacancy that priority routing chooses when the command runs; the owner follows the same rules as adding to a vacancy. Admin, Head Recruiter and Recruiter; 404 for everyone else and for a candidate the caller cannot read; 409 `ROUTING_NO_VACANCY`, `ROUTING_CHOICE_CHANGED` (`details` holds the new choice) when the chosen vacancy differs from `expectedVacancyId`, `ACTIVE_APPLICATION_IN_GROUP`, `ACTIVE_IN_OTHER_GROUP` and `TL_REJECTED_RECENTLY` unless listed in `acknowledged` (`details.rejectedOn`; `details.pending` holds the open warning codes, comma-separated), `POSITION_INACTIVE`, `IDEMPOTENCY_KEY_REUSED`, `STALE_STATE`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Applications'],
    body: submitToPositionSchema,
    response: applicationSchema,
    successStatus: 201,
    errors: [404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) =>
    submitToPosition(ctx, body, idempotencyKey),
);
