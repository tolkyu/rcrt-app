'use client';

import { Suspense, useState } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import { MenuPlaceholder } from './draft-row-menu';

const loadActions = () =>
  import('./status-actions').then((module) => module.default);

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
  return <LoadedStatusActions vacancy={vacancy} preview={preview} />;
}

function LoadedStatusActions({
  vacancy,
  preview,
}: {
  vacancy: VacancyDetail;
  preview: boolean;
}) {
  const { Component: StatusActions, failed } = useLoadedComponent(loadActions);
  if (failed) return null;
  if (!StatusActions) return <Placeholder preview={preview} />;
  return (
    <LoadBoundary fallback={null}>
      <Suspense fallback={<Placeholder preview={preview} />}>
        <StatusActions vacancy={vacancy} preview={preview} />
      </Suspense>
    </LoadBoundary>
  );
}
