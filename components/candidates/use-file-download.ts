'use client';

import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';
import { mintCvUrl } from '@/lib/candidate-cv';
import { queryKeys } from '@/lib/query-keys';

export function useFileDownload(candidateId: string, enabled: () => boolean) {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const recheck = useCallback(() => {
    queryClient
      .invalidateQueries({ queryKey: queryKeys.candidateFiles(candidateId) })
      .catch(() => undefined);
  }, [queryClient, candidateId]);
  const clearFailure = useCallback(() => setFailed(false), []);
  const download = async (fileId: string) => {
    if (!enabled() || busyId) return;
    setBusyId(fileId);
    setFailed(false);
    try {
      const minted = await mintCvUrl(fileId, 'attachment');
      if (enabled()) window.location.assign(minted.url);
    } catch (error) {
      setFailed(true);
      if (error instanceof ApiError && [403, 404].includes(error.status))
        recheck();
    } finally {
      setBusyId(null);
    }
  };
  return { busyId, failed, clearFailure, download, recheck };
}
