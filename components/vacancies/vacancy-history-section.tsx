'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { FeedSkeleton } from '@/components/history/history-skeleton';
import { HydrationGate } from '@/components/ui/hydration-gate';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { Me } from '@/lib/schemas/me';
import { VacancyHistoryFrame } from './vacancy-history-frame';

const VacancyHistory = lazy(() =>
  import('./vacancy-history').then((module) => ({
    default: module.VacancyHistory,
  })),
);

function Unavailable() {
  const t = useTranslations('vacancies.history');
  return (
    <VacancyHistoryFrame>
      <p role="alert" className="bg-surface-muted rounded-lg p-3 text-sm">
        {t('chunkFailed')}
      </p>
    </VacancyHistoryFrame>
  );
}

export function VacancyHistorySection({
  id,
  grants,
}: {
  id: string;
  grants: Me['grants'];
}) {
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense
        fallback={
          <VacancyHistoryFrame>
            <div className="skeleton-delayed">
              <FeedSkeleton />
            </div>
          </VacancyHistoryFrame>
        }
      >
        <HydrationGate>
          <VacancyHistory key={id} id={id} grants={grants} />
        </HydrationGate>
      </Suspense>
    </LoadBoundary>
  );
}
