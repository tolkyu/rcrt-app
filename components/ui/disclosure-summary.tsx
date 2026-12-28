import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

export function DisclosureSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
      <ChevronRight
        aria-hidden="true"
        className="size-3.5 shrink-0 group-open:rotate-90"
      />
      {children}
    </summary>
  );
}
