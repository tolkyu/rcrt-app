'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

const HEADING_ID = 'vacancy-routing-group';

export function RoutingGroupFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('vacancies.routingGroup');
  return (
    <section aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID} className="mb-2 text-sm font-semibold">
        {t('title')}
      </h2>
      {children}
    </section>
  );
}

export function RoutingGroupSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-2">
      {[0, 1, 2].map((row) => (
        <Skeleton key={row} className="h-20" />
      ))}
    </div>
  );
}
