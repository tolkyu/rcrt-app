import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { retryServerErrors } from './vacancy-detail';

export const calendarQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: queryKeys.calendar(from, to),
    retry: retryServerErrors,
    queryFn: ({ signal }) =>
      apiRequest(`/calendar?${new URLSearchParams({ from, to }).toString()}`, {
        schema: async () =>
          (await import('@/lib/schemas/calendar')).calendarSchema,
        signal,
        background: true,
      }),
  });
