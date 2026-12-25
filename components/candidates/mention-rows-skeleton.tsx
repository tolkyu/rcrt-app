import { Skeleton } from '@/components/ui/skeleton';

export function MentionRowsSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-2 p-3">
      {[0, 1, 2].map((row) => (
        <Skeleton key={row} className="h-9 w-full" />
      ))}
    </div>
  );
}
