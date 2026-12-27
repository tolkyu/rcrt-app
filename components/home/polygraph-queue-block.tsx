'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { PolygraphQueueSkeleton } from './polygraph-queue-skeleton';

const PolygraphQueue = lazy(() => import('./polygraph-queue'));

export function PolygraphQueueBlock() {
  const t = useTranslations('applications.polygraph');
  return (
    <LoadBoundary
      fallback={
        <p role="alert" className="text-muted-foreground text-sm">
          {t('loadError')}
        </p>
      }
    >
      <Suspense fallback={<PolygraphQueueSkeleton />}>
        <PolygraphQueue />
      </Suspense>
    </LoadBoundary>
  );
}
