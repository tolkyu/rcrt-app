'use client';

import { SectionError } from '@/components/states/section-error';

export function CalendarChunkFailed() {
  return (
    <SectionError description="" onRetry={() => window.location.reload()} />
  );
}
