'use client';

import { useRef, useState } from 'react';
import { CALENDAR_FILE_NAME } from '@/lib/calendar-options';

const REVOKE_DELAY_MS = 60_000;

function saveFile(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = CALENDAR_FILE_NAME;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function useIcsDownload() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const lock = useRef(false);
  const download = async (interviewId: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusyId(interviewId);
    setFailedId(null);
    try {
      const response = await fetch(`/api/v1/interviews/${interviewId}/ics`, {
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('download refused');
      saveFile(await response.blob());
    } catch {
      setFailedId(interviewId);
    } finally {
      lock.current = false;
      setBusyId(null);
    }
  };
  return { busyId, failedId, download };
}
