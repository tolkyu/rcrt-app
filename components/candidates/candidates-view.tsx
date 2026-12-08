'use client';

import { hashKey, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Search, SearchX, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FilterBarResults } from '@/components/ui/filter-bar';
import {
  candidateApiFilters,
  hasCandidateFilters,
  parseCandidatePageFilters,
  withCandidateFilters,
  withoutHiddenPoolFilter,
} from '@/lib/candidate-filters';
import { navigateCandidates } from '@/lib/candidate-navigation';
import {
  candidateFilterOptionsQuery,
  candidatesQuery,
} from '@/lib/queries/candidates';
import { loadOrReload } from '@/lib/load-or-reload';
import type { Me } from '@/lib/schemas/me';
import {
  candidateFilterLayout,
  type CandidateFilterLayout,
} from './candidate-filter-fields';
import { CandidatesFilters } from './candidates-filters';
import { CandidatesList } from './candidates-list';
import { CandidatesListSkeleton } from './candidates-list-skeleton';
import { CandidatesPager } from './candidates-pager';
import { useCandidateSearch } from './use-candidate-search';
import { useCandidatesAccess } from './use-candidates-access';

const CandidatesError = dynamic(() =>
  loadOrReload(() => import('./candidates-error')).then(
    (module) => module.CandidatesError,
  ),
);
const CandidatesClosed = dynamic(() =>
  loadOrReload(() => import('./candidates-closed')).then(
    (module) => module.CandidatesClosed,
  ),
);

function ClosedView({ reason }: { reason: 'session' | 'read' | 'scope' }) {
  return reason === 'session' ? (
    <CandidatesListSkeleton />
  ) : (
    <Suspense fallback={<CandidatesListSkeleton />}>
      <CandidatesClosed />
    </Suspense>
  );
}

export function CandidatesView({
  grants,
  canSearchContacts,
  canFilterPool,
}: {
  grants: Me['grants'];
  canSearchContacts: boolean;
  canFilterPool: boolean;
}) {
  const t = useTranslations('candidates.list');
  const router = useRouter();
  const params = useSearchParams();
  const searchKey = params.toString();
  const urlFilters = useMemo(
    () => parseCandidatePageFilters(new URLSearchParams(searchKey)),
    [searchKey],
  );
  const filters = useMemo(
    () => withoutHiddenPoolFilter(urlFilters, canFilterPool),
    [urlFilters, canFilterPool],
  );
  const hiddenPool = Boolean(urlFilters.poolOnly) && !filters.poolOnly;
  useEffect(() => {
    if (hiddenPool)
      navigateCandidates(
        (current) => withCandidateFilters(current, { poolOnly: undefined }),
        'replaceState',
      );
  }, [hiddenPool]);

  const apiFilters = useMemo(() => candidateApiFilters(filters), [filters]);
  const search = useCandidateSearch();
  const q = search.input.kind === 'READY' ? search.input.q : undefined;
  const searchBlocked =
    search.input.kind === 'TOO_SHORT' || search.input.kind === 'TOO_LONG';
  const listOptions = candidatesQuery(apiFilters, q);
  const filterOptions = candidateFilterOptionsQuery();
  const access = useCandidatesAccess({
    grants,
    readKeys: [listOptions.queryKey, filterOptions.queryKey],
    lifetime: search.lifetime,
    clearLocal: search.clear,
    refresh: () => router.refresh(),
  });
  const closed = access.state.kind === 'unavailable' ? access.state : null;
  const subscribed = !closed;
  const list = useInfiniteQuery({
    ...listOptions,
    enabled: () => access.enabled() && !searchBlocked,
    subscribed,
  });
  const options = useQuery({
    ...filterOptions,
    enabled: access.enabled,
    subscribed,
  });

  const generation = `${hashKey(listOptions.queryKey)}:${search.lifetime}`;
  const [shown, setShown] = useState<number | null>(null);
  const [transition, setTransition] = useState({ generation, revision: 0 });
  if (transition.generation !== generation)
    setTransition({ generation, revision: transition.revision + 1 });

  const readable = access.state.kind === 'readable' && !searchBlocked;
  const data = readable ? list.data : undefined;
  const optionData = closed ? undefined : options.data;
  const [layout, setLayout] = useState<CandidateFilterLayout>({
    owner: false,
    vertical: false,
  });
  const nextLayout = optionData ? candidateFilterLayout(optionData) : null;
  if (
    nextLayout &&
    (nextLayout.owner !== layout.owner ||
      nextLayout.vertical !== layout.vertical)
  )
    setLayout(nextLayout);
  const items = useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data],
  );
  const filtered = hasCandidateFilters(filters) || q !== undefined;
  const failed = list.isError ? list : options.isError ? options : null;
  const retry = () => {
    if (!access.enabled()) return;
    if (list.isError)
      void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch());
    if (options.isError) void options.refetch();
  };
  const reset = () => {
    search.clear();
    navigateCandidates(() => ({}), 'replaceState');
  };
  const refreshing =
    Boolean(data) && list.isRefetching && !list.isFetchingNextPage;

  const canReset = hasCandidateFilters(filters) || search.text !== '';
  let body: ReactNode = null;
  if (searchBlocked)
    body = (
      <EmptyState
        icon={Search}
        title={t('searchBlocked.title')}
        description={
          search.input.kind === 'TOO_LONG'
            ? t('searchBlocked.tooLong')
            : t('searchBlocked.tooShort')
        }
      />
    );
  else if (!data) {
    body = failed ? (
      <Suspense fallback={null}>
        <CandidatesError
          error={failed.error}
          source={failed === options ? 'options' : 'list'}
          onRetry={retry}
          retrying={failed.isFetching}
        />
      </Suspense>
    ) : (
      <CandidatesListSkeleton />
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={filtered ? SearchX : Users}
        title={filtered ? t('filteredEmpty.title') : t('empty.title')}
        description={
          filtered ? t('filteredEmpty.description') : t('empty.description')
        }
      />
    );
  } else
    body = (
      <CandidatesList
        items={items}
        filters={filters}
        generation={generation}
        epoch={transition.revision}
        resumed={shown !== null && transition.revision > shown}
        onShown={setShown}
      />
    );

  if (closed) return <ClosedView reason={closed.reason} />;
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <CandidatesFilters
        filters={filters}
        options={optionData}
        layout={layout}
        canFilterPool={canFilterPool}
        canSearchContacts={canSearchContacts}
        searchText={search.text}
        searchKind={search.input.kind}
        onSearchText={search.setText}
        onApply={(next) =>
          navigateCandidates(
            (current) =>
              withCandidateFilters(current, {
                stage: undefined,
                vacancyId: undefined,
                ownerId: undefined,
                verticalId: undefined,
                source: undefined,
                poolOnly: undefined,
                ...next,
              }),
            'replaceState',
          )
        }
        onChange={(patch) =>
          navigateCandidates(
            (current) => withCandidateFilters(current, patch),
            'replaceState',
          )
        }
        reset={
          canReset && (
            <Button
              variant="outline"
              className="h-11 md:h-10 md:px-2"
              onClick={reset}
            >
              {t('resetFilters')}
            </Button>
          )
        }
      />
      <FilterBarResults aria-label={t('resultsLabel')} busy={refreshing}>
        <Card className="overflow-hidden p-0">{body}</Card>
      </FilterBarResults>
      {data && list.isError && (
        <Suspense fallback={null}>
          <CandidatesError
            error={list.error}
            onRetry={retry}
            retrying={list.isFetching}
          />
        </Suspense>
      )}
      {data && items.length > 0 && (
        <CandidatesPager
          count={items.length}
          refreshing={refreshing}
          hasNext={list.hasNextPage}
          loadingMore={list.isFetchingNextPage}
          onLoadMore={() => {
            if (access.enabled()) void list.fetchNextPage();
          }}
        />
      )}
    </>
  );
}
