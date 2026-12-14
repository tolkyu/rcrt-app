'use client';

import { useEffect, useRef } from 'react';

export function useSubmissionLock() {
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const tryLock = () => {
    if (busyRef.current) return false;
    busyRef.current = true;
    return true;
  };
  const release = () => {
    busyRef.current = false;
  };
  return { mountedRef, busyRef, tryLock, release };
}
