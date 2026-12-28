'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/shell/page-header';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { SectionError } from '@/components/states/section-error';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { settingsOfferTemplateQuery } from '@/lib/queries/settings';
import { OfferTemplateForm } from './offer-template-form';

const OFFER_TEMPLATE_PATH = '/settings/offer-template';

export function OfferTemplateView() {
  const t = useTranslations('settings.offerTemplate');
  const tSettings = useTranslations('settings');
  const tStates = useTranslations('states');
  const { data, error, isError, isFetching, refetch } = useQuery(
    settingsOfferTemplateQuery(),
  );
  const mfa = error instanceof ApiError && error.code === 'MFA_REQUIRED';

  let body;
  if (data !== undefined) body = <OfferTemplateForm data={data} />;
  else if (isError)
    body = mfa ? null : (
      <Card>
        <SectionError onRetry={() => void refetch()} retrying={isFetching} />
      </Card>
    );
  else
    body = (
      <div role="status" className="skeleton-delayed flex flex-col gap-4">
        <span className="sr-only">{tStates('loading')}</span>
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );

  return (
    <div className="max-w-3xl">
      <PageHeader title={t('title')} />
      {mfa && (
        <MfaRequiredAlert
          message={tSettings('mfaRequired')}
          next={OFFER_TEMPLATE_PATH}
        />
      )}
      {body}
    </div>
  );
}
