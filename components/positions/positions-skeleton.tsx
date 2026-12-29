'use client';

import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import type { ListLayout } from '@/lib/use-list-layout';

export function PositionsSkeleton({ layout }: { layout: ListLayout }) {
  const t = useTranslations('states');
  return (
    <div role="status" className="skeleton-delayed">
      <span className="sr-only">{t('loading')}</span>
      {layout === 'table' ? (
        <div className="flex flex-col gap-2 p-4">
          <Skeleton className="h-9 w-full" />
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      )}
    </div>
  );
}
