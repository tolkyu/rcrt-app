'use client';

import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';

const SKELETON_ROWS = 6;

export function FeedSkeleton({
  announce = true,
  rows = SKELETON_ROWS,
}: {
  announce?: boolean;
  rows?: number;
}) {
  const t = useTranslations('states');
  return (
    <div className="space-y-3">
      {announce && (
        <p role="status" className="sr-only">
          {t('loading')}
        </p>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-start gap-3 py-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-3 w-10" />
        </div>
      ))}
    </div>
  );
}
