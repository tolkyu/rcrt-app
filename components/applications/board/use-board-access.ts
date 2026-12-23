'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useLayoutEffect, useState } from 'react';
import { denialOf, type Denial } from '@/lib/access-denial';
import { ApiError } from '@/lib/api-client';
import { denialReloadStarted } from '@/lib/denial-log';
import { queryKeys } from '@/lib/query-keys';

const SCOPE_CHANGED: Denial = {
  reason: 'scope',
  code: 'APPLICATION_SCOPE_CHANGED',
};

const openedStamps = new WeakMap<QueryClient, string>();

function claimBoards(client: QueryClient, stamp: string) {
  const previous = openedStamps.get(client);
  if (previous !== undefined && previous !== stamp)
    client.removeQueries({ queryKey: queryKeys.applicationBoards() });
  openedStamps.set(client, stamp);
  return stamp;
}

function purgeBoards(client: QueryClient, code: string) {
  const cache = client.getQueryCache();
  for (const query of cache.findAll({
    queryKey: queryKeys.applicationBoards(),
  })) {
    query.destroy();
    query.setState({
      data: undefined,
      dataUpdatedAt: 0,
      error: new ApiError(403, code),
      status: 'error',
      fetchStatus: 'idle',
      isInvalidated: true,
    });
    if (!query.getObserversCount()) cache.remove(query);
  }
}

export function useBoardAccess(stamp: string) {
  const client = useQueryClient();
  const router = useRouter();
  const [opened] = useState(() => claimBoards(client, stamp));
  const [denial, setDenial] = useState<Denial | null>(null);
  const closed = denial ?? (stamp === opened ? null : SCOPE_CHANGED);
  const code = closed?.code;
  const reason = closed?.reason;

  const deny = useCallback((error: unknown) => {
    const next = denialOf(error);
    if (next) setDenial((current) => current ?? next);
    return next !== null;
  }, []);

  useLayoutEffect(() => {
    if (!code) return;
    purgeBoards(client, code);
    if (reason !== 'session' || !denialReloadStarted(client)) router.refresh();
    return () => {
      client.removeQueries({ queryKey: queryKeys.applicationBoards() });
    };
  }, [client, router, code, reason]);

  return { closed, deny };
}
