import { Skeleton } from '@/components/ui/skeleton';

export function CommentRowsSkeleton() {
  return (
    <div aria-hidden="true" className="skeleton-delayed space-y-4">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-3">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function NoteRowsSkeleton() {
  return (
    <div aria-hidden="true" className="skeleton-delayed space-y-3">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  );
}

export function CommentsPlaceholder() {
  return (
    <div className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-36" />
      <CommentRowsSkeleton />
    </div>
  );
}

export function NotesPlaceholder() {
  return (
    <div className="min-w-0 space-y-3">
      <Skeleton className="h-7 w-52" />
      <NoteRowsSkeleton />
    </div>
  );
}
