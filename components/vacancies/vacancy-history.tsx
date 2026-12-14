'use client';

import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { useReadAccess } from '@/components/candidates/use-candidate-card-access';
import { HistoryFeed } from '@/components/history/history-feed';
import { vacancyDetailQuery } from '@/lib/queries/vacancy-detail';
import { vacancyHistoryQuery } from '@/lib/queries/vacancy-history';
import type { Me } from '@/lib/schemas/me';
import { VacancyHistoryFrame } from './vacancy-history-frame';
import { VacancyHistoryRow } from './vacancy-history-row';

export function VacancyHistory({
  id,
  grants,
}: {
  id: string;
  grants: Me['grants'];
}) {
  const t = useTranslations('vacancies.history');
  const router = useRouter();
  const queryClient = useQueryClient();
  const options = vacancyHistoryQuery(id);
  const access = useReadAccess(options.queryKey, {
    grants,
    readKeys: [options.queryKey],
    clearLocal: () => undefined,
    refresh: () => router.refresh(),
  });
  const closed = access.state.kind === 'unavailable';
  const history = useInfiniteQuery({
    ...options,
    enabled: access.enabled,
    subscribed: !closed,
  });
  const { dataUpdatedAt } = useQuery({
    ...vacancyDetailQuery(id),
    enabled: false,
  });
  const seen = useRef(dataUpdatedAt);
  useEffect(() => {
    if (seen.current === dataUpdatedAt) return;
    const first = seen.current === 0;
    seen.current = dataUpdatedAt;
    if (!first && access.enabled())
      void queryClient.invalidateQueries({
        queryKey: vacancyHistoryQuery(id).queryKey,
        exact: true,
      });
  });

  return (
    <VacancyHistoryFrame>
      {closed ? (
        <p role="alert" className="bg-surface-muted rounded-lg p-3 text-sm">
          {t('unavailable')}
        </p>
      ) : (
        <HistoryFeed
          query={history}
          readable={access.state.kind === 'readable'}
          enabled={access.enabled}
          reset={() =>
            queryClient.resetQueries({
              queryKey: options.queryKey,
              exact: true,
            })
          }
          copy={{
            error: t('error'),
            pageError: t('pageError'),
            retry: t('retry'),
            reset: t('reset'),
            loadMore: t('loadMore'),
            loadingMore: t('loadingMore'),
            empty: t('empty'),
            shown: (count) => t('shown', { count }),
            month: (at) => t('month', { at }),
            day: (at) => t('day', { at }),
          }}
          renderRow={(event) => (
            <VacancyHistoryRow key={event.id} event={event} />
          )}
          header={null}
        />
      )}
    </VacancyHistoryFrame>
  );
}
