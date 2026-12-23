import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const myTasksQuery = () =>
  queryOptions({
    queryKey: queryKeys.tasksMe(),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest('/me/tasks', {
        schema: async () => (await import('@/lib/schemas/tasks')).myTasksSchema,
        signal,
        background: true,
      }),
  });
