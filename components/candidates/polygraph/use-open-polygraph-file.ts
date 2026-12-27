'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { mintPolygraphFileUrl } from '@/lib/polygraph-upload';
import { queryKeys } from '@/lib/query-keys';
import type { PolygraphAccess } from './candidate-polygraph';

export function useOpenPolygraphFile(
  candidateId: string,
  applicationId: string,
  access: PolygraphAccess,
) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const open = async (resultId: string) => {
    if (!access.enabled() || busy) return;
    const capture = access.capture();
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setBusy(resultId);
    setFailed(null);
    try {
      const { url } = await mintPolygraphFileUrl(
        applicationId,
        resultId,
        tab ? 'inline' : 'attachment',
      );
      if (!capture.isCurrent()) tab?.close();
      else if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      setFailed(resultId);
      if (error instanceof ApiError && [403, 404].includes(error.status))
        client
          .invalidateQueries({
            queryKey: queryKeys.candidatePolygraph(candidateId, applicationId),
          })
          .catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };
  return { busy, failed, open: (resultId: string) => void open(resultId) };
}
