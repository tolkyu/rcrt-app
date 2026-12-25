'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { useLoadedComponent } from '@/lib/use-loaded-component';

const loadSection = () =>
  import('./priority-override-section').then((module) => module.default);

const Placeholder = () => <Skeleton aria-hidden="true" className="h-24" />;

function Unavailable() {
  const t = useTranslations('vacancies.priorityOverride');
  return (
    <p role="status" className="text-muted-foreground min-h-11 text-sm">
      {t('unavailable')}
    </p>
  );
}

export function PriorityOverrideSlot(props: {
  vacancy: VacancyDetail;
  preview: boolean;
}) {
  const { Component: Section, failed } = useLoadedComponent(loadSection);
  if (failed) return <Unavailable />;
  if (!Section) return <Placeholder />;
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={<Placeholder />}>
        <Section {...props} />
      </Suspense>
    </LoadBoundary>
  );
}
