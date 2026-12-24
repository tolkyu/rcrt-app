import { Skeleton } from '@/components/ui/skeleton';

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
