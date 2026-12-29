'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { mayReadVacancyBonus, type BonusViewer } from '@/lib/bonus-access';
import type { VacancyDetail } from '@/lib/schemas/vacancy';

const VacancyBonusBlock = lazy(() =>
  import('./vacancy-bonus-block').then((module) => ({
    default: module.VacancyBonusBlock,
  })),
);

function Unavailable() {
  const t = useTranslations('bonus');
  return (
    <p role="alert" className="text-muted-foreground text-sm">
      {t('loadError')}
    </p>
  );
}

export function VacancyBonusSection({
  vacancy,
  viewer,
}: {
  vacancy: VacancyDetail;
  viewer: BonusViewer;
}) {
  if (!mayReadVacancyBonus(viewer, vacancy)) return null;
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={null}>
        <VacancyBonusBlock key={vacancy.id} vacancy={vacancy} viewer={viewer} />
      </Suspense>
    </LoadBoundary>
  );
}
