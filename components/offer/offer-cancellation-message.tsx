'use client';

import { useTranslations } from 'next-intl';
import CandidateReadyMessage from '@/components/candidates/candidate-ready-message';
import { useOfferDate } from './offer-terms';

export default function OfferCancellationMessage({
  letterDate,
  telegram,
  hideTitle = false,
}: {
  letterDate: string;
  telegram: string | null;
  hideTitle?: boolean;
}) {
  const t = useTranslations('applications.offer.message');
  const title = useTranslations('applications.pipeline.cancellation')('title');
  const day = useOfferDate();
  return (
    <CandidateReadyMessage
      title={title}
      text={t('cancelled', { date: day(letterDate) })}
      telegram={telegram}
      hideTitle={hideTitle}
    />
  );
}
