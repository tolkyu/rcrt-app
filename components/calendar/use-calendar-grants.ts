'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

const openedStamps = new WeakMap<QueryClient, string>();

export function useCalendarGrants(stamp: string) {
  const client = useQueryClient();
  const previous = openedStamps.get(client);
  if (previous === stamp) return;
  if (previous !== undefined)
    client.removeQueries({ queryKey: queryKeys.calendarAll() });
  openedStamps.set(client, stamp);
}
