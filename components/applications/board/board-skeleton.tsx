import { Skeleton } from '@/components/ui/skeleton';
import { BOARD_STAGES } from '@/lib/application-board';

const card = (key: number) => (
  <Skeleton key={key} className="h-24 w-full rounded-xl" />
);

export function BoardSkeleton() {
  return (
    <>
      <div className="flex gap-3 overflow-hidden max-md:hidden">
        {BOARD_STAGES.map((stage) => (
          <div
            key={stage}
            className="bg-surface-muted flex w-76 shrink-0 flex-col gap-2 rounded-xl p-2"
          >
            <Skeleton className="h-10 w-full rounded-lg" />
            {[0, 1, 2].map(card)}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3 md:hidden">
        <Skeleton className="h-11 w-full" />
        {[0, 1, 2, 3].map(card)}
      </div>
    </>
  );
}
