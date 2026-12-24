import { Skeleton } from '@/components/ui/skeleton';

export default function InvitationsLoading() {
  return (
    <div className="skeleton-delayed flex flex-col gap-4">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
