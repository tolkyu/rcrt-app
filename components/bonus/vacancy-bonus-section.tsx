'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import {
  mayChangeVacancyBonus,
  mayReadVacancyBonus,
  type BonusViewer,
} from '@/lib/bonus-access';
import { vacancyBonusQuery } from '@/lib/queries/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { isoDay } from './bonus-day';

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

function Placeholder({
  vacancy,
  viewer,
}: {
  vacancy: VacancyDetail;
  viewer: BonusViewer;
}) {
  const t = useTranslations('bonus');
  const { data } = useQuery({
    ...vacancyBonusQuery(vacancy.id, vacancy.position?.id ?? null),
    enabled: false,
  });
  const canChange = mayChangeVacancyBonus(viewer);
  const proposes = !canChange && data?.editing !== undefined;
  const pending = data?.pendingChange;
  if (!canChange && !proposes && !pending && !data?.terms) return null;
  const editable =
    (canChange || (proposes && pending === null)) &&
    (vacancy.status === 'OPEN' || vacancy.status === 'ON_HOLD');
  return (
    <div aria-hidden="true" className="flex flex-col gap-2">
      <Skeleton className="h-5 w-16" />
      <Skeleton
        className={
          data?.terms && data.source === 'VACANCY' ? 'h-6 w-48' : 'h-5 w-32'
        }
      />
      {pending && <Skeleton className={pending.own ? 'h-24' : 'h-12'} />}
      {editable && <Skeleton className="h-11 w-32" />}
      {data?.nextChangeFrom && (
        <p className="invisible text-sm">
          {t('limit', { date: isoDay(data.nextChangeFrom) })}
        </p>
      )}
    </div>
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
      <Suspense fallback={<Placeholder vacancy={vacancy} viewer={viewer} />}>
        <VacancyBonusBlock key={vacancy.id} vacancy={vacancy} viewer={viewer} />
      </Suspense>
    </LoadBoundary>
  );
}
