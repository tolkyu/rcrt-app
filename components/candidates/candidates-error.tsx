'use client';

import { Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';

/** A search limit (429) is not a failure to retry at once: it says to wait, and the retry stays available. Everything else is the shared section error. */
export function CandidatesError({
  error,
  onRetry,
  retrying,
}: {
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations('candidates.list');
  const tCommon = useTranslations('common');
  if (!(error instanceof ApiError && error.status === 429))
    return <SectionError onRetry={onRetry} retrying={retrying} />;
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 px-4 py-8 text-center"
    >
      <span className="bg-warning-subtle flex size-12 items-center justify-center rounded-full">
        <Clock className="text-warning-text size-6" aria-hidden="true" />
      </span>
      <p className="text-muted-foreground max-w-sm text-sm">
        {t('rateLimited')}
      </p>
      <Button variant="secondary" onClick={onRetry} disabled={retrying}>
        {tCommon('retry')}
      </Button>
    </div>
  );
}
