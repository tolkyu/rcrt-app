'use client';

import { useEffect, useRef, useState } from 'react';
import {
  classifyPolygraphUpload,
  isPolygraphPdf,
  uploadPolygraphPdf,
  type PolygraphUploadFailure,
} from '@/lib/polygraph-upload';
import type { PolygraphAccess } from './candidate-polygraph';

export interface UploadedPdf {
  fileId?: string;
  name?: string;
  size?: number;
}

export function usePdfUpload(
  applicationId: string,
  access: PolygraphAccess,
  initial: UploadedPdf | null,
  onStale: () => void,
) {
  const [uploaded, setUploaded] = useState(initial);
  const [sending, setSending] = useState<{
    file: File;
    percent: number;
  } | null>(null);
  const [failure, setFailure] = useState<{
    reason: Exclude<PolygraphUploadFailure, 'stale'>;
    file: File | null;
  } | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const start = async (file: File) => {
    if (!access.enabled()) return;
    active.current?.abort();
    active.current = null;
    setSending(null);
    if (!isPolygraphPdf(file)) {
      setFailure({ reason: 'wrongFile', file: null });
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const capture = access.capture();
    const current = () => !controller.signal.aborted && capture.isCurrent();
    setFailure(null);
    setSending({ file, percent: 0 });
    try {
      const fileId = await uploadPolygraphPdf(applicationId, file, {
        signal: controller.signal,
        onProgress: (percent) => {
          if (current()) setSending({ file, percent });
        },
      });
      if (current()) setUploaded({ fileId, name: file.name, size: file.size });
    } catch (error) {
      if (!current()) return;
      const reason = classifyPolygraphUpload(error);
      if (reason === 'stale') onStale();
      else setFailure({ reason, file: reason === 'wrongFile' ? null : file });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setSending(null);
      }
    }
  };

  return {
    uploaded,
    sending,
    failure,
    start: (file: File) => void start(file),
    cancel: () => {
      active.current?.abort();
      active.current = null;
      setSending(null);
    },
  };
}
