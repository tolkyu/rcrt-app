import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function NotFoundPanel({
  title,
  description,
  toStart,
}: {
  title: string;
  description: string;
  toStart: string;
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <span className="bg-primary-subtle flex size-14 items-center justify-center rounded-full">
        <SearchX className="text-brand size-7" aria-hidden="true" />
      </span>
      <h1 className="text-display-xl text-foreground">{title}</h1>
      <p className="text-muted-foreground text-sm">{description}</p>
      <Link
        href="/"
        className={cn(buttonVariants({ variant: 'secondary' }), 'min-h-11')}
      >
        {toStart}
      </Link>
    </div>
  );
}
