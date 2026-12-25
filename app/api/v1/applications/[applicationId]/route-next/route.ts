import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { routeToNextTeamLeadSchema } from '@/lib/schemas/routing';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { routeToNextTeamLead } from '@/server/services/application-route-offer';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/route-next',
    operationId: 'routeToNextTeamLead',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.route'),
    idempotent: true,
    summary:
      '«Передати»: pass a rejected candidate to the chosen next Team Lead (ROUTE-08, ROUTE-09). Creates the successor application at `SUBMITTED_TO_TL` with the copied screening data and returns it. Same access as `listRoutingOptions`. 409 `ALREADY_PASSED_ON`, `ROUTING_OFFER_UNAVAILABLE`, `VACANCY_NOT_ELIGIBLE` (not in the group or skipped, also for a Team Lead who rejected the candidate less than 180 days ago), `STALE_STATE`, `ACTIVE_APPLICATION_IN_GROUP`, `IDEMPOTENCY_KEY_REUSED`; 400 `OWNER_NOT_ELIGIBLE` or an `ownerId` that is not expected; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored successor',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: routeToNextTeamLeadSchema,
    response: applicationSchema,
    errors: [400, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    routeToNextTeamLead(ctx, params.applicationId, body, idempotencyKey),
);
