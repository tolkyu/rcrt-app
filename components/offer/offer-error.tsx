'use client';

import { useTranslations } from 'next-intl';
import { PipelineError } from '@/components/applications/pipeline-error';
import { classifyPipelineFailure } from '@/lib/application-pipeline';
import { offerErrorKey } from '@/lib/offer-failure';

export function OfferError({ error }: { error: unknown }) {
  const t = useTranslations('applications.offer.errors');
  const key = offerErrorKey(error);
  return key ? (
    t(key)
  ) : (
    <PipelineError failure={classifyPipelineFailure(error)} />
  );
}
