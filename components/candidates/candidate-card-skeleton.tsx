import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import { FeedSkeleton } from '@/components/history/history-skeleton';

const STEPS = 8;
const CELLS = 5;

export function CandidateCardSkeleton() {
  const t = useTranslations('candidates.card');
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <p role="status" className="sr-only">
        {t('loading')}
      </p>
      <div className="flex items-start gap-4">
        <Skeleton className="size-16 shrink-0 rounded-full sm:size-20" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-5.5 w-20" />
        </div>
      </div>
      <div className="border-border bg-surface grid grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: CELLS }, (_, index) => (
          <div key={index} className="space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
      <div className="flex">
        {Array.from({ length: STEPS }, (_, index) => (
          <div key={index} className="flex flex-1 flex-col items-center gap-2">
            <Skeleton className="size-7 rounded-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
      <FeedSkeleton announce={false} />
    </div>
  );
}
