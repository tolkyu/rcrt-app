import { polygraphLocationOptionsSchema } from '@/lib/schemas/polygraph-location';
import { defineRoute } from '@/server/http/route';
import { listPolygraphLocationOptions } from '@/server/services/polygraph-location';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/polygraph-locations',
    operationId: 'listPolygraphLocations',
    permission: 'vertical.read',
    requireGrant: 'polygraph.schedule',
    summary:
      'Active polygraph places for the schedule dialog (Admin, Head HR, HR)',
    tags: ['Polygraph'],
    response: polygraphLocationOptionsSchema,
    errors: [403, 404],
  },
  (ctx) => listPolygraphLocationOptions(ctx),
);
