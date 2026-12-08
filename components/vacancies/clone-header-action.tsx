'use client';

import { lazy, Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';

const CloneVacancyButton = lazy(() => import('./clone-vacancy-button'));

const Placeholder = () => (
  <span
    aria-hidden="true"
    className="h-11 max-md:min-w-0 max-md:flex-1 md:w-36"
  />
);

export function CloneHeaderAction({
  vacancy,
}: {
  vacancy: { id: string; number: string };
}) {
  return (
    <LoadBoundary fallback={null}>
      <Suspense fallback={<Placeholder />}>
        <CloneVacancyButton vacancy={vacancy} />
      </Suspense>
    </LoadBoundary>
  );
}
