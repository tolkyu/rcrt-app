import { statisticsOptionsSchema } from '@/lib/schemas/statistics';
import { defineRoute } from '@/server/http/route';
import { listStatisticsOptions } from '@/server/services/statistics';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/statistics/options',
    operationId: 'listStatisticsOptions',
    permission: 'statistics.funnel.read',
    summary:
      'Scoped statistics filter options (STAT-09, VIS-02/03). 404 without the grant',
    tags: ['Statistics'],
    response: statisticsOptionsSchema,
    errors: [404, 429],
  },
  (ctx) => listStatisticsOptions(ctx),
);
