import {
  polygraphQueueQuerySchema,
  polygraphQueueSchema,
} from '@/lib/schemas/polygraph-queue';
import { defineRoute } from '@/server/http/route';
import { listPolygraphQueue } from '@/server/services/polygraph-queue';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/polygraph/queue',
    operationId: 'listPolygraphQueue',
    permission: 'application.read',
    requireGrant: ['polygraph.assign', 'polygraph.assign.self'],
    summary:
      'Polygraph queue of the HR screen (D252): HR sees attempts assigned to the caller and unassigned ones of the vertical, Head HR sees unassigned ones and then those waiting for review; ordered by session time, then by entry to the stage',
    tags: ['Polygraph'],
    query: polygraphQueueQuerySchema,
    response: polygraphQueueSchema,
    errors: [403, 404],
  },
  (ctx, { query }) => listPolygraphQueue(ctx, query),
);
