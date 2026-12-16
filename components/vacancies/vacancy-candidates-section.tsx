'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { HydrationGate } from '@/components/ui/hydration-gate';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import type { Me } from '@/lib/schemas/me';
import { VacancyCandidatesFrame } from './vacancy-candidates-frame';

const VacancyCandidates = lazy(() =>
  import('./vacancy-candidates').then((module) => ({
    default: module.VacancyCandidates,
  })),
);

function Placeholder() {
  const t = useTranslations('vacancies.candidates');
  return (
    <VacancyCandidatesFrame>
      <div role="status" className="skeleton-delayed flex flex-col gap-4">
        <span className="sr-only">{t('loading')}</span>
        <Skeleton className="h-17 w-full rounded-lg" />
        <Skeleton className="h-11 w-60 max-w-full rounded-lg" />
        <Skeleton className="h-68 w-full rounded-lg" />
      </div>
    </VacancyCandidatesFrame>
  );
}

function Unavailable() {
  const t = useTranslations('vacancies.candidates');
  return (
    <VacancyCandidatesFrame>
      <p role="alert" className="bg-surface-muted rounded-lg p-3 text-sm">
        {t('chunkFailed')}
      </p>
    </VacancyCandidatesFrame>
  );
}

export function VacancyCandidatesSection({
  id,
  grants,
}: {
  id: string;
  grants: Me['grants'];
}) {
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={<Placeholder />}>
        <HydrationGate>
          <VacancyCandidates key={id} id={id} grants={grants} />
        </HydrationGate>
      </Suspense>
    </LoadBoundary>
  );
}
