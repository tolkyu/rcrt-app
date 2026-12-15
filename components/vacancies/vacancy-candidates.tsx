'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { useReadAccess } from '@/components/candidates/use-candidate-card-access';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  vacancyApplicationsQuery,
  vacancyStageCountsQuery,
} from '@/lib/queries/vacancy-applications';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { VacancyApplicationState } from '@/lib/schemas/vacancy-application';
import { activeApplicationTotal } from '@/lib/vacancy-application-counts';
import {
  APPLICATION_STATE_PARAM,
  applicationStateSearch,
  parseApplicationState,
} from '@/lib/vacancy-application-state';
import { VacancyApplicationsList } from './vacancy-applications-list';
import { VacancyCandidatesFrame } from './vacancy-candidates-frame';
import { VacancyPoolAction } from './vacancy-pool-action';
import { VacancyCandidatesSkeleton } from './vacancy-candidates-skeleton';
import {
  VacancyFunnel,
  VacancyFunnelError,
  VacancyFunnelSkeleton,
} from './vacancy-funnel';

export function VacancyCandidates({
  id,
  grants,
}: {
  id: string;
  grants: Me['grants'];
}) {
  const t = useTranslations('vacancies.candidates');
  const router = useRouter();
  const params = useSearchParams();
  const state = parseApplicationState(params.getAll(APPLICATION_STATE_PARAM));
  const countsOptions = vacancyStageCountsQuery(id);
  const listOptions = vacancyApplicationsQuery(id, state);
  const access = useReadAccess(queryKeys.vacancyApplicationsAll(id), {
    grants,
    readKeys: [countsOptions.queryKey, listOptions.queryKey],
    clearLocal: () => undefined,
    refresh: () => router.refresh(),
  });
  const closed = access.state.kind === 'unavailable';
  const counts = useQuery({
    ...countsOptions,
    enabled: access.enabled,
    subscribed: !closed,
  });
  const list = useInfiniteQuery({
    ...listOptions,
    enabled: access.enabled,
    subscribed: !closed,
  });
  const items = useMemo(
    () => list.data?.pages.flatMap((page) => page.items),
    [list.data],
  );

  if (closed)
    return (
      <VacancyCandidatesFrame>
        <p role="alert" className="bg-surface-muted rounded-lg p-3 text-sm">
          {t('unavailable')}
        </p>
      </VacancyCandidatesFrame>
    );

  const retryCounts = () => {
    if (access.enabled()) void counts.refetch();
  };
  const retryList = () => {
    if (!access.enabled()) return;
    void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch());
  };
  const tab = (value: VacancyApplicationState, count: number | undefined) => {
    const label = t(value === 'active' ? 'tabActive' : 'tabClosed');
    return {
      value,
      label: count === undefined ? label : t('tabWithCount', { label, count }),
    };
  };
  const select = (value: string) => {
    const search = applicationStateSearch(
      new URLSearchParams(params),
      parseApplicationState(value),
    );
    window.history.replaceState(null, '', search || window.location.pathname);
  };

  let body: ReactNode;
  if (!items)
    body = list.isError ? (
      <SectionError onRetry={retryList} retrying={list.isFetching} />
    ) : (
      <VacancyCandidatesSkeleton />
    );
  else if (items.length === 0)
    body = (
      <EmptyState
        icon={Users}
        title={t(state === 'active' ? 'emptyActive' : 'emptyClosed')}
        description={t(
          state === 'active'
            ? 'emptyActiveDescription'
            : 'emptyClosedDescription',
        )}
      />
    );
  else
    body = (
      <>
        <VacancyApplicationsList
          key={state}
          items={items}
          hasMore={list.hasNextPage}
        />
        {list.isError && (
          <SectionError onRetry={retryList} retrying={list.isFetching} />
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-muted-foreground text-sm">
            {t('shown', { count: items.length })}
          </p>
          {list.hasNextPage && !list.isError && (
            <Button
              variant="outline"
              className="h-11"
              disabled={list.isFetchingNextPage}
              onClick={() => {
                if (access.enabled()) void list.fetchNextPage();
              }}
            >
              {list.isFetchingNextPage ? t('loadingMore') : t('loadMore')}
            </Button>
          )}
        </div>
      </>
    );

  return (
    <VacancyCandidatesFrame action={<VacancyPoolAction id={id} />}>
      {counts.data ? (
        <VacancyFunnel counts={counts.data} />
      ) : counts.isError ? (
        <VacancyFunnelError
          onRetry={retryCounts}
          retrying={counts.isFetching}
        />
      ) : (
        <VacancyFunnelSkeleton />
      )}
      <SegmentedControl
        aria-label={t('tabsLabel')}
        value={state}
        onValueChange={select}
        options={[
          tab('active', counts.data && activeApplicationTotal(counts.data)),
          tab('closed', counts.data?.closed),
        ]}
      />
      {body}
    </VacancyCandidatesFrame>
  );
}
