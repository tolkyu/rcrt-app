'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import {
  CALENDAR_FILE_NAME,
  POLYGRAPH_CALENDAR_FILE_NAME,
} from '@/lib/calendar-options';
import { queryKeys } from '@/lib/query-keys';

const REVOKE_DELAY_MS = 60_000;
const ACCESS_LOST = new Set([401, 403, 404]);

const FILE_NAMES = {
  interviews: CALENDAR_FILE_NAME,
  polygraphs: POLYGRAPH_CALENDAR_FILE_NAME,
};

function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function useIcsDownload() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const lock = useRef(false);
  const attempt = useRef(0);
  const queryClient = useQueryClient();
  const clear = useCallback(() => {
    attempt.current += 1;
    setFailedId(null);
  }, []);
  const download = async (eventId: string, source: keyof typeof FILE_NAMES) => {
    if (lock.current) return;
    lock.current = true;
    setBusyId(eventId);
    setFailedId(null);
    const current = ++attempt.current;
    try {
      const response = await fetch(`/api/v1/${source}/${eventId}/ics`, {
        credentials: 'same-origin',
      });
      if (ACCESS_LOST.has(response.status))
        queryClient
          .invalidateQueries({ queryKey: queryKeys.calendarAll() })
          .catch(() => undefined);
      if (!response.ok) throw new Error('download refused');
      saveFile(await response.blob(), FILE_NAMES[source]);
    } catch {
      if (attempt.current === current) setFailedId(eventId);
    } finally {
      lock.current = false;
      setBusyId(null);
    }
  };
  return { busyId, failedId, download, clear };
}
