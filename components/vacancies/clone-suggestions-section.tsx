'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useId, useRef } from 'react';
import { HydrationGate } from '@/components/ui/hydration-gate';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import type { VacancyDetail } from '@/lib/schemas/vacancy';

const CloneSuggestions = lazy(() => import('./clone-suggestions'));

export function CloneSuggestionsSkeleton() {
  const t = useTranslations('states');
  return (
    <div role="status" className="skeleton-delayed flex flex-col gap-2">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-34 w-full rounded-lg sm:h-24" />
      <Skeleton className="h-34 w-full rounded-lg sm:h-24" />
      <Skeleton className="h-34 w-full rounded-lg sm:h-24" />
    </div>
  );
}

export function CloneSuggestionsSection({
  vacancy,
}: {
  vacancy: VacancyDetail;
}) {
  const t = useTranslations('vacancies.cloneSuggestions');
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const source = vacancy.cloneSource;
  if (!source) return null;
  const [before, after] = t('description', { number: '\u0000' }).split(
    '\u0000',
  );
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          className="text-sm font-semibold focus:outline-none"
        >
          {t('title')}
        </h2>
        <p className="text-muted-foreground text-sm">
          {before}
          {source.vacancyId ? (
            <Link
              href={`/vacancies/${source.vacancyId}`}
              className="text-foreground font-medium underline"
            >
              {source.number}
            </Link>
          ) : (
            source.number
          )}
          {after}
        </p>
      </div>
      <LoadBoundary
        fallback={
          <p role="alert" className="bg-surface-muted rounded-lg p-3 text-sm">
            {t('loadError')}
          </p>
        }
      >
        <Suspense fallback={<CloneSuggestionsSkeleton />}>
          <HydrationGate>
            <CloneSuggestions
              key={vacancy.id}
              vacancyId={vacancy.id}
              status={vacancy.status}
              source={source}
              headingRef={headingRef}
            />
          </HydrationGate>
        </Suspense>
      </LoadBoundary>
    </section>
  );
}
