'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import { RoutingGroupFrame, RoutingGroupSkeleton } from './routing-group-frame';

const loadPanel = () =>
  import('./routing-group-panel').then((module) => module.default);

function Unavailable({ onRetry }: { onRetry: () => void }) {
  const states = useTranslations('states');
  const common = useTranslations('common');
  return (
    <RoutingGroupFrame>
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p>{states('errorTitle')}</p>
        <Button variant="outline" className="h-11" onClick={onRetry}>
          {common('retry')}
        </Button>
      </div>
    </RoutingGroupFrame>
  );
}

const Placeholder = () => (
  <RoutingGroupFrame>
    <RoutingGroupSkeleton />
  </RoutingGroupFrame>
);

export function RoutingGroupSlot({ vacancyId }: { vacancyId: string }) {
  const {
    Component: Panel,
    failed,
    attempt,
    retry,
  } = useLoadedComponent(loadPanel);
  if (failed) return <Unavailable onRetry={retry} />;
  if (!Panel) return <Placeholder />;
  return (
    <LoadBoundary key={attempt} fallback={<Unavailable onRetry={retry} />}>
      <Suspense fallback={<Placeholder />}>
        <Panel vacancyId={vacancyId} />
      </Suspense>
    </LoadBoundary>
  );
}
