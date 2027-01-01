import {
  statisticsQuerySchema,
  statisticsSummarySchema,
} from '@/lib/schemas/statistics';
import { defineRoute } from '@/server/http/route';
import { getStatisticsSummary } from '@/server/services/statistics-summary';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/statistics/overview/summary',
    operationId: 'getStatisticsSummary',
    permission: 'statistics.funnel.read',
    summary:
      'Three scoped hiring counts with Kyiv comparison periods (STAT-09, D319)',
    tags: ['Statistics'],
    query: statisticsQuerySchema,
    response: statisticsSummarySchema,
    errors: [400, 404, 429],
  },
  (ctx, { query }) => getStatisticsSummary(ctx, query),
);
