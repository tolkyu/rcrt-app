'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { useLoadedComponent } from '@/lib/use-loaded-component';

const loadSection = () =>
  import('./priority-override-section').then((module) => module.default);

const Placeholder = () => <Skeleton aria-hidden="true" className="h-24" />;

function Unavailable({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('vacancies.priorityOverride');
  const common = useTranslations('common');
  return (
    <div role="alert" className="flex flex-col items-start gap-2 text-sm">
      <p>{t('unavailable')}</p>
      <Button variant="outline" className="h-11" onClick={onRetry}>
        {common('retry')}
      </Button>
    </div>
  );
}

export function PriorityOverrideSlot(props: {
  vacancy: VacancyDetail;
  preview: boolean;
}) {
  const {
    Component: Section,
    failed,
    attempt,
    retry,
  } = useLoadedComponent(loadSection);
  if (failed) return <Unavailable onRetry={retry} />;
  if (!Section) return <Placeholder />;
  return (
    <LoadBoundary key={attempt} fallback={<Unavailable onRetry={retry} />}>
      <Suspense fallback={<Placeholder />}>
        <Section {...props} />
      </Suspense>
    </LoadBoundary>
  );
}
