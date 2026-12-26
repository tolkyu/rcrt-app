import {
  openPolygraphsQuerySchema,
  openPolygraphsSchema,
} from '@/lib/schemas/open-applications';
import { userParamsSchema } from '@/lib/schemas/user';
import { defineRoute } from '@/server/http/route';
import { listOpenPolygraphsOfUser } from '@/server/services/polygraph-open-work';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/users/{userId}/open-polygraphs',
    operationId: 'listOpenPolygraphsOfUser',
    permission: 'application.read',
    requireGrant: 'polygraph.assign',
    summary:
      'Open polygraphs assigned to the user, as open work for deactivation and role removal (ROLE-06, D43): the first 50 by age with the total, plus the active HR and Head HR of their verticals. Admin sees all verticals, a Head HR only their own',
    tags: ['Polygraph'],
    params: userParamsSchema,
    query: openPolygraphsQuerySchema,
    response: openPolygraphsSchema,
    errors: [400, 403, 404],
  },
  (ctx, { params, query }) =>
    listOpenPolygraphsOfUser(ctx, params.userId, query),
);
