'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';

export function useShareLink(
  path: string,
  copiedMessage: string,
  capture?: () => { isCurrent: () => boolean },
) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const copyPending = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const shareRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, []);
  const retire = () => {
    generation.current += 1;
    copyPending.current = false;
    setFailedUrl(null);
    setCopying(false);
  };
  const copy = async () => {
    if (copyPending.current) return;
    const access = capture?.();
    if (access && !access.isCurrent()) return;
    const operation = ++generation.current;
    const current = () =>
      mounted.current &&
      operation === generation.current &&
      (!access || access.isCurrent());
    copyPending.current = true;
    setCopying(true);
    setFailedUrl(null);
    const url = new URL(path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      if (current()) toast.success(copiedMessage);
    } catch {
      if (current()) setFailedUrl(url);
    } finally {
      if (operation === generation.current) {
        copyPending.current = false;
        if (mounted.current) setCopying(false);
      }
    }
  };
  const dismiss = () => {
    retire();
    shareRef.current?.focus();
  };
  return { shareRef, copying, failedUrl, copy, dismiss, retire };
}
