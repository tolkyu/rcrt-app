'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { FEED_RETRY_MS } from '@/lib/feed-retry';

export function RealtimeBridge() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let mounted = true;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      import('@/lib/realtime-feed').then(
        (module) => {
          if (mounted) stop = module.startRealtimeFeed(queryClient);
        },
        () => {
          if (mounted) timer = setTimeout(start, FEED_RETRY_MS);
        },
      );
    };
    start();
    return () => {
      mounted = false;
      clearTimeout(timer);
      stop?.();
    };
  }, [queryClient]);
  return null;
}
