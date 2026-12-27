import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export const GRID_HEIGHT =
  'h-[max(24rem,calc(100dvh-var(--calendar-chrome,24.5rem)-env(safe-area-inset-bottom)))] md:h-[max(24rem,calc(100dvh-20.5rem))]';

export const DAY_CHROME = 'max-md:[--calendar-chrome:27.75rem]';

export function CalendarListSkeleton() {
  return (
    <div aria-hidden="true" data-calendar-skeleton="">
      <Skeleton className="mb-2 h-5 w-56" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-lg md:h-14" />
        ))}
      </div>
    </div>
  );
}

export function CalendarGridSkeleton() {
  return (
    <div
      aria-hidden="true"
      data-calendar-skeleton=""
      className={cn(
        'border-border bg-surface mb-4 overflow-hidden rounded-lg border',
        GRID_HEIGHT,
      )}
    >
      <div className="border-border h-9 border-b" />
      <div className="relative">
        {Array.from({ length: 12 }, (_, index) => (
          <div key={index} className="border-border h-[60px] border-t" />
        ))}
        <div className="absolute inset-x-14 top-2 grid grid-cols-3 gap-x-4 gap-y-16">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-14 rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function CalendarBodySkeleton({ view }: { view: string | undefined }) {
  return (
    <>
      {(!view || view === 'list') && (
        <div className={view ? undefined : 'md:hidden'}>
          <CalendarListSkeleton />
        </div>
      )}
      {view !== 'list' && (
        <div
          className={
            view === 'day' ? DAY_CHROME : !view ? 'max-md:hidden' : undefined
          }
        >
          <CalendarGridSkeleton />
        </div>
      )}
    </>
  );
}
