'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { HISTORY_FILTERS, type HistoryFilter } from '@/lib/candidate-history';
import { candidateHistoryQuery } from '@/lib/queries/candidate-card';
import { groupHistoryEvents } from './candidate-history-groups';
import { CandidateHistoryRow } from './candidate-history-row';
import type { useCandidateCardAccess } from './use-candidate-card-access';

const SKELETON_ROWS = 6;

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;

function FeedSkeleton() {
  const t = useTranslations('candidates.history');
  return (
    <div aria-busy="true" className="space-y-3">
      <p role="status" className="sr-only">
        {t('loading')}
      </p>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div key={index} className="flex items-start gap-3 py-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-3 w-10" />
        </div>
      ))}
    </div>
  );
}

function FeedNotice({
  message,
  action,
  busy,
  onAction,
}: {
  message: string;
  action: string;
  busy: boolean;
  onAction: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 py-3"
    >
      <p className="text-muted-foreground text-sm">{message}</p>
      <Button
        variant="outline"
        className="h-11"
        disabled={busy}
        onClick={onAction}
      >
        {action}
      </Button>
    </div>
  );
}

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
  const data = access.state.kind === 'readable' ? history.data : undefined;
  const groups = useMemo(
    () => groupHistoryEvents(data?.pages.flatMap((page) => page.items) ?? []),
    [data],
  );
  if (closed) return null;

  const shown = groups.reduce(
    (total, month) =>
      total + month.days.reduce((sum, day) => sum + day.events.length, 0),
    0,
  );
  const pageFailed = Boolean(data) && history.isFetchNextPageError;
  const invalidCursor =
    pageFailed &&
    history.error instanceof ApiError &&
    history.error.status === 400;
  const guarded = (action: () => unknown) => () => {
    if (access.enabled()) void action();
  };
  const changeFilter = (value: string) => {
    const next = HISTORY_FILTERS.find((item) => item === value);
    if (next && next !== filter && access.enabled()) onFilterChange(next);
  };

  let body;
  if (!data) {
    body = history.isError ? (
      <FeedNotice
        message={t('error')}
        action={t('retry')}
        busy={history.isFetching}
        onAction={guarded(() => history.refetch())}
      />
    ) : (
      <FeedSkeleton />
    );
  } else if (shown === 0) {
    body = (
      <p className="text-muted-foreground py-6 text-sm">
        {filter === 'all' ? t('empty') : t('filteredEmpty')}
      </p>
    );
  } else {
    body = (
      <>
        <div className="space-y-6">
          {groups.map((month) => (
            <section key={month.key} className="space-y-2">
              <h3 className="text-foreground text-base font-semibold first-letter:uppercase">
                {t('month', { at: new Date(month.at) })}
              </h3>
              {month.days.map((day) => (
                <div
                  key={day.key}
                  className="[contain-intrinsic-size:auto_160px] [content-visibility:auto]"
                >
                  <h4 className="text-muted-foreground text-sm font-medium">
                    {t('day', { at: new Date(day.at) })}
                  </h4>
                  <ul className="divide-border divide-y">
                    {day.events.map((event) => (
                      <CandidateHistoryRow key={event.id} event={event} />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </div>
        {pageFailed && (
          <FeedNotice
            message={t('pageError')}
            action={invalidCursor ? t('reset') : t('retry')}
            busy={history.isFetching}
            onAction={guarded(() =>
              invalidCursor
                ? queryClient.resetQueries({
                    queryKey: options.queryKey,
                    exact: true,
                  })
                : history.fetchNextPage(),
            )}
          />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-muted-foreground text-sm">
            {t('shown', { count: shown })}
          </p>
          {history.hasNextPage && !pageFailed && (
            <Button
              variant="outline"
              className="h-11"
              disabled={history.isFetching}
              onClick={guarded(() => history.fetchNextPage())}
            >
              {history.isFetchingNextPage ? t('loadingMore') : t('loadMore')}
            </Button>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <SegmentedControl
        aria-label={t('filtersLabel')}
        value={filter}
        onValueChange={changeFilter}
        options={HISTORY_FILTERS.map((item) => ({
          value: item,
          label: t(`filters.${item}`),
        }))}
      />
      {body}
    </div>
  );
}
