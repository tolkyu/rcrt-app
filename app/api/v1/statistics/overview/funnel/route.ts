import {
  statisticsQuerySchema,
  statisticsFunnelSchema,
} from '@/lib/schemas/statistics';
import { defineRoute } from '@/server/http/route';
import { getStatisticsFunnel } from '@/server/services/statistics-funnel';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/statistics/overview/funnel',
    operationId: 'getStatisticsFunnel',
    permission: 'statistics.funnel.read',
    summary: 'Scoped candidate cohort funnel (STAT-02)',
    tags: ['Statistics'],
    query: statisticsQuerySchema,
    response: statisticsFunnelSchema,
    errors: [400, 404, 429],
  },
  (ctx, { query }) => getStatisticsFunnel(ctx, query),
);
