'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { HistoryFeed } from '@/components/history/history-feed';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { HISTORY_FILTERS, type HistoryFilter } from '@/lib/candidate-history';
import { candidateHistoryQuery } from '@/lib/queries/candidate-card';
import { CandidateHistoryRow } from './candidate-history-row';
import type { useCandidateCardAccess } from './use-candidate-card-access';

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;

export function CandidateHistoryFeed({
  candidateId,
  filter,
  onFilterChange,
  access,
}: {
  candidateId: string;
  filter: HistoryFilter;
  onFilterChange: (filter: HistoryFilter) => void;
  access: Access;
}) {
  const t = useTranslations('candidates.history');
  const queryClient = useQueryClient();
  const options = candidateHistoryQuery(candidateId, filter);
  const closed = access.state.kind === 'unavailable';
  const history = useInfiniteQuery({
    ...options,
    enabled: access.enabled,
    subscribed: !closed,
  });
  if (closed) return null;

  const changeFilter = (value: string) => {
    const next = HISTORY_FILTERS.find((item) => item === value);
    if (next && next !== filter && access.enabled()) onFilterChange(next);
  };

  return (
    <HistoryFeed
      query={history}
      readable={access.state.kind === 'readable'}
      enabled={access.enabled}
      reset={() =>
        queryClient.resetQueries({ queryKey: options.queryKey, exact: true })
      }
      copy={{
        error: t('error'),
        pageError: t('pageError'),
        retry: t('retry'),
        reset: t('reset'),
        loadMore: t('loadMore'),
        loadingMore: t('loadingMore'),
        empty: filter === 'all' ? t('empty') : t('filteredEmpty'),
        shown: (count) => t('shown', { count }),
        month: (at) => t('month', { at }),
        day: (at) => t('day', { at }),
      }}
      renderRow={(event) => (
        <CandidateHistoryRow key={event.id} event={event} />
      )}
      header={
        <>
          <h2 className="text-foreground text-lg font-semibold">
            {t('title')}
          </h2>
          <SegmentedControl
            aria-label={t('filtersLabel')}
            value={filter}
            onValueChange={changeFilter}
            className="flex flex-wrap *:flex-auto"
            options={HISTORY_FILTERS.map((item) => ({
              value: item,
              label: t(`filters.${item}`),
            }))}
          />
        </>
      }
    />
  );
}
