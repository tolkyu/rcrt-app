'use client';

import { useTranslations } from 'next-intl';
import { NotFoundPanel } from '@/components/states/not-found-panel';

export function CandidatesClosed() {
  const t = useTranslations('errors');
  const tStates = useTranslations('states');
  return (
    <NotFoundPanel
      title={t('notFoundTitle')}
      description={t('notFoundDescription')}
      toStart={tStates('toStart')}
    />
  );
}
