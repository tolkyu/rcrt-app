'use client';

import { useTranslations } from 'next-intl';
import { Suspense, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';

export function LazyPart<T>({
  initial,
  create,
  fallback,
  children,
}: {
  initial: T;
  create: () => T;
  fallback?: ReactNode;
  children: (part: T) => ReactNode;
}) {
  const t = useTranslations();
  const [{ part, attempt }, setPart] = useState(() => ({
    part: initial,
    attempt: 0,
  }));
  const failed = (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      {t('applications.pipeline.error.loadFailed')}
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => setPart({ part: create(), attempt: attempt + 1 })}
      >
        {t('common.retry')}
      </Button>
    </div>
  );
  return (
    <LoadBoundary key={attempt} fallback={failed}>
      <Suspense fallback={fallback}>{children(part)}</Suspense>
    </LoadBoundary>
  );
}
