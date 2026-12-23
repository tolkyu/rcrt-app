'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { apiRequest, isSessionLoss } from '@/lib/api-client';
import { startChangeFeed } from '@/lib/realtime-bridge';
import { tabMutationId } from '@/lib/tab-mutation-id';

export function RealtimeBridge() {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      startChangeFeed({
        loadSession: () =>
          apiRequest('/auth/realtime', {
            method: 'POST',
            body: {},
            schema: () =>
              import('@/lib/schemas/realtime').then(
                (module) => module.realtimeSessionSchema,
              ),
            background: true,
          }).catch((error: unknown) => {
            if (isSessionLoss(error)) return null;
            throw error;
          }),
        connect: async (session, handlers) =>
          (await import('@/lib/realtime-connection')).connectRealtime(
            session,
            handlers,
          ),
        invalidate: (events) => {
          import('@/lib/realtime-invalidation')
            .then((module) => module.applyChanges(queryClient, events))
            .catch(() => queryClient.invalidateQueries())
            .catch(() => undefined);
        },
        random: Math.random,
        invalidateAll: () => {
          queryClient.invalidateQueries().catch(() => undefined);
        },
        ownMutationId: tabMutationId(),
      }),
    [queryClient],
  );
  return null;
}
