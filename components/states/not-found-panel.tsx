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
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-brand size-7"
          aria-hidden="true"
        >
          <path d="m13.5 8.5-5 5" />
          <path d="m8.5 8.5 5 5" />
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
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
