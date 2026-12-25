'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import { RoutingGroupFrame, RoutingGroupSkeleton } from './routing-group-frame';

const loadPanel = () =>
  import('./routing-group-panel').then((module) => module.default);

function Unavailable() {
  const t = useTranslations('states');
  return (
    <RoutingGroupFrame>
      <p role="status" className="text-muted-foreground min-h-11 text-sm">
        {t('errorTitle')}
      </p>
    </RoutingGroupFrame>
  );
}

const Placeholder = () => (
  <RoutingGroupFrame>
    <RoutingGroupSkeleton />
  </RoutingGroupFrame>
);

export function RoutingGroupSlot({ vacancyId }: { vacancyId: string }) {
  const { Component: Panel, failed } = useLoadedComponent(loadPanel);
  if (failed) return <Unavailable />;
  if (!Panel) return <Placeholder />;
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={<Placeholder />}>
        <Panel vacancyId={vacancyId} />
      </Suspense>
    </LoadBoundary>
  );
}
