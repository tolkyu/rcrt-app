'use client';

import type { ReactNode } from 'react';
import { useHydrated } from '@/lib/use-hydrated';

export function HydrationGate({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  return (
    <fieldset disabled={!hydrated} data-hydration-gate="" className="contents">
      {children}
    </fieldset>
  );
}
