'use client';

import { lazy, Suspense, useState } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { MenuPlaceholder } from './draft-row-menu';

const StatusActions = lazy(() => import('./status-actions'));

const Placeholder = ({ preview }: { preview: boolean }) => (
  <>
    <MenuPlaceholder />
    {!preview && (
      <span
        aria-hidden="true"
        className="h-11 max-md:order-last max-md:basis-full md:w-32"
      />
    )}
  </>
);

export function StatusHeaderActions({
  vacancy,
  preview,
}: {
  vacancy: VacancyDetail;
  preview: boolean;
}) {
  const [actionable, setActionable] = useState(false);
  if (
    !actionable &&
    (vacancy.statusActions.length > 0 || vacancy.needsMfa || vacancy.canDelete)
  )
    setActionable(true);
  if (!actionable) return null;
  return (
    <LoadBoundary fallback={null}>
      <Suspense fallback={<Placeholder preview={preview} />}>
        <StatusActions vacancy={vacancy} preview={preview} />
      </Suspense>
    </LoadBoundary>
  );
}
