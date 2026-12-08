'use client';

import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { CandidateCardSkeleton } from './candidate-card-skeleton';

export function CandidateCardUnavailable({
  reason,
}: {
  reason: 'session' | 'read' | 'scope';
}) {
  const t = useTranslations('errors');
  return reason === 'session' ? (
    <CandidateCardSkeleton />
  ) : (
    <EmptyState
      icon={SearchX}
      title={t('notFoundTitle')}
      description={t('notFoundDescription')}
    />
  );
}

export function CandidateCardLoadError({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying: boolean;
}) {
  return <SectionError onRetry={onRetry} retrying={retrying} />;
}
