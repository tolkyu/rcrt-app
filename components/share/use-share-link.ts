'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';

export function useShareLink(path: string, copiedMessage: string) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const copyPending = useRef(false);
  const mounted = useRef(false);
  const shareRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const copy = async () => {
    if (copyPending.current) return;
    copyPending.current = true;
    setCopying(true);
    setFailedUrl(null);
    const url = new URL(path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      if (mounted.current) toast.success(copiedMessage);
    } catch {
      if (mounted.current) setFailedUrl(url);
    } finally {
      copyPending.current = false;
      if (mounted.current) setCopying(false);
    }
  };
  const dismiss = () => {
    setFailedUrl(null);
    shareRef.current?.focus();
  };
  return { shareRef, copying, failedUrl, copy, dismiss };
}
