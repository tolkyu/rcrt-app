import { dashboardKpiSchema } from '@/lib/schemas/dashboard';
import { defineRoute } from '@/server/http/route';
import { getDashboardKpi } from '@/server/services/dashboard';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/dashboard/kpi',
    operationId: 'getDashboardKpi',
    permission: 'dashboard.kpi.read',
    summary:
      'Count the four dashboard tiles (D155) inside what the caller may see',
    tags: ['Dashboard'],
    response: dashboardKpiSchema,
    errors: [404],
  },
  (ctx) => getDashboardKpi(ctx),
);
