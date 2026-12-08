'use client';

import { Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';

export function CandidatesError({
  error,
  source = 'list',
  onRetry,
  retrying,
}: {
  error: unknown;
  source?: 'list' | 'options';
  onRetry: () => void;
  retrying: boolean;
}) {
  const t = useTranslations('candidates.list');
  const tCommon = useTranslations('common');
  if (!(error instanceof ApiError && error.status === 429))
    return (
      <SectionError
        title={
          source === 'options' ? t('optionsFailed.title') : t('loadFailed')
        }
        description={
          source === 'options' ? t('optionsFailed.description') : undefined
        }
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 px-4 py-8 text-center"
    >
      <span className="bg-warning-subtle flex size-12 items-center justify-center rounded-full">
        <Clock className="text-warning-text size-6" aria-hidden="true" />
      </span>
      <p className="text-foreground text-sm font-semibold">
        {t('rateLimited.title')}
      </p>
      <p className="text-muted-foreground max-w-sm text-sm">
        {t('rateLimited.description')}
      </p>
      <Button
        variant="secondary"
        className="min-h-11"
        onClick={onRetry}
        disabled={retrying}
      >
        {tCommon('retry')}
      </Button>
    </div>
  );
}
