import { Skeleton } from '@/components/ui/skeleton';

export function PolygraphQueueSkeleton() {
  return (
    <div
      role="status"
      className="border-border bg-surface skeleton-delayed rounded-xl border"
    >
      <div className="p-4">
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="divide-border divide-y border-t">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="flex flex-col gap-1.5 px-4 py-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56 max-w-full" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
