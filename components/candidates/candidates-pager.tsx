'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** Count line and «Показати ще» under the list; the cursor stays in the query, never in the URL. */
export function CandidatesPager({
  count,
  refreshing,
  hasNext,
  loadingMore,
  onLoadMore,
}: {
  count: number;
  refreshing: boolean;
  hasNext: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const t = useTranslations('candidates.list');
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-muted-foreground text-sm">
        {refreshing
          ? t('refreshing')
          : count > 0
            ? t('shown', { count })
            : null}
      </p>
      {hasNext && (
        <Button
          variant="outline"
          className="h-11"
          disabled={refreshing || loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? t('loadingMore') : t('loadMore')}
        </Button>
      )}
    </div>
  );
}
