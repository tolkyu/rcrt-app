import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { routingOptionsSchema } from '@/lib/schemas/routing';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { listRoutingOptions } from '@/server/services/application-route-offer';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/routing-options',
    operationId: 'listRoutingOptions',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.route'),
    summary:
      'Open offer to pass a rejected candidate to the next Team Lead (ROUTE-08, ROUTE-09, D215, D217, D219): the offer kind and the published vacancies of the group in routing order, each with the reason it is skipped. For Admin, Head Recruiter of the vertical and the owning Recruiter; a `PICK_HEAD` offer, or one whose owner is no longer an eligible sourcer, only for Head Recruiter and Admin, with the new responsible recruiter in `owner`. 404 for everyone else; 409 `ROUTING_OFFER_UNAVAILABLE` (no open offer, the group is occupied or the candidate is deleted) or `ALREADY_PASSED_ON`',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: routingOptionsSchema,
    errors: [404, 409],
  },
  (ctx, { params }) => listRoutingOptions(ctx, params.applicationId),
);
