import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const dashboardKpiQuery = () =>
  queryOptions({
    queryKey: queryKeys.dashboardKpi(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/dashboard/kpi', {
        schema: async () =>
          (await import('@/lib/schemas/dashboard')).dashboardKpiSchema,
        signal,
        background: true,
      }),
  });
