'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { toast } from '@/lib/toast';

export const LazyClaimDialog = lazy(() => import('./claim-vacancy-dialog'));

export function LazyDialog({
  open,
  onFailed,
  failedMessage,
  children,
}: {
  open: boolean;
  onFailed: () => void;
  failedMessage?: string;
  children: ReactNode;
}) {
  const t = useTranslations();
  const [attempt, setAttempt] = useState(0);
  if (!open) return null;
  return (
    <LoadBoundary
      key={attempt}
      fallback={null}
      onError={() => {
        toast.error(failedMessage ?? t('vacancies.team.loadFailed'), {
          id: 'team:chunk',
        });
        setAttempt((current) => current + 1);
        onFailed();
      }}
    >
      <Suspense fallback={null}>{children}</Suspense>
    </LoadBoundary>
  );
}
