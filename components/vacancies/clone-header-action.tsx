'use client';

import { Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { LoadBoundary } from '@/components/ui/load-boundary';

const CloneVacancyButton = lazy(() => import('./clone-vacancy-button'));

const sizeClass = 'h-11 max-md:min-w-0 max-md:flex-1 md:w-36';

const Placeholder = () => <span aria-hidden="true" className={sizeClass} />;

function Unavailable() {
  const t = useTranslations('vacancies.clone');
  return (
    <DisabledReason reason={t('unavailable')} className="max-md:flex-1">
      <Button size="sm" variant="outline" className={sizeClass}>
        <Copy aria-hidden="true" />
        {t('action')}
      </Button>
    </DisabledReason>
  );
}

export function CloneHeaderAction({
  vacancy,
}: {
  vacancy: { id: string; number: string };
}) {
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={<Placeholder />}>
        <CloneVacancyButton vacancy={vacancy} />
      </Suspense>
    </LoadBoundary>
  );
}
