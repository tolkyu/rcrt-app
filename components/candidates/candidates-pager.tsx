'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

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
        {refreshing ? t('refreshing') : t('shown', { count })}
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
