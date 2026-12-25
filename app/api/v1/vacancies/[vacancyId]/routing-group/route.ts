import { routingGroupSchema } from '@/lib/schemas/routing-group';
import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { getRoutingGroup } from '@/server/services/vacancy-routing-group';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/routing-group',
    operationId: 'getRoutingGroup',
    permission: 'vacancy.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.create'),
    summary:
      'Routing group of a visible vacancy (ROUTE-01, ROUTE-09, ROUTE-11, D188): the published OPEN vacancies of its position and vertical in routing order, each with the Team Lead name, the effective priority and its source, the skip reason that does not depend on a candidate, `canOpen`, and the automatic routing switch of the vertical. For Admin, Head Recruiter and Recruiter of the vertical; 404 for everyone else',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    response: routingGroupSchema,
    errors: [404],
  },
  (ctx, { params }) => getRoutingGroup(ctx, params.vacancyId),
);
