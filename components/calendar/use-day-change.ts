'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { kyivDate } from '@/lib/kyiv-date';

export function useDayChange(now: number) {
  const router = useRouter();
  const day = kyivDate(new Date(now));
  const seen = useRef(day);
  useEffect(() => {
    if (seen.current === day) return;
    seen.current = day;
    router.refresh();
  }, [day, router]);
}
