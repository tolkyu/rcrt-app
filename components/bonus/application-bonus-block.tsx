'use client';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { applicationBonusQuery } from '@/lib/queries/application-bonus';
import { ApplicationBonusContent } from './application-bonus-content';
import { ApplicationBonusLoading } from './application-bonus-loading';
import type { ApplicationBonusProps } from './application-bonus-section';
export default function ApplicationBonusBlock({
  candidateId,
  application,
  access,
}: ApplicationBonusProps) {
  const t = useTranslations('candidates.bonus');
  const common = useTranslations('common');
  const query = useQuery({
    ...applicationBonusQuery(candidateId, application.id, application.version),
    enabled: access.enabled,
    subscribed: access.state.kind !== 'unavailable',
  });
  if (
    access.state.kind !== 'readable' ||
    (query.error instanceof ApiError &&
      [401, 403, 404].includes(query.error.status))
  )
    return null;
  return (
    <>
      {query.isError && (
        <div
          role="alert"
          className="flex min-h-11 flex-wrap items-center gap-2 text-sm"
        >
          <p>{t('loadError')}</p>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => {
              void query.refetch();
            }}
          >
            {common('retry')}
          </Button>
        </div>
      )}
      {query.data ? (
        <ApplicationBonusContent bonus={query.data} />
      ) : (
        !query.isError && <ApplicationBonusLoading />
      )}
    </>
  );
}
