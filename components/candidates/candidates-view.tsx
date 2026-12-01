'use client';

import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { SearchX, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, type ReactNode } from 'react';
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
import { CandidatesError } from './candidates-error';
import { CandidatesFilters } from './candidates-filters';
import { CandidatesList } from './candidates-list';
import { CandidatesPager } from './candidates-pager';
import { CandidatesSkeleton } from './candidates-skeleton';
import { useCandidateSearch } from './use-candidate-search';

/** «Кандидати» (STORY-CAND-04-1): filters live in the URL, the search text only in memory, the cursor only in the query. */
export function CandidatesView({
  canSearchContacts,
  canFilterPool,
}: {
  canSearchContacts: boolean;
  canFilterPool: boolean;
}) {
  const t = useTranslations('candidates.list');
  const tCommon = useTranslations('common');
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
  const query = useInfiniteQuery({
    ...candidatesQuery(apiFilters, q),
    placeholderData: keepPreviousData,
  });
  const options = useQuery(candidateFilterOptionsQuery());

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const filtered = hasCandidateFilters(filters) || q !== undefined;
  const emptyResult = Boolean(query.data) && items.length === 0;
  const retry = () =>
    void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch());
  const reset = () => {
    search.clear();
    navigateCandidates(() => ({}), 'replaceState');
  };

  let body: ReactNode;
  if (!query.data) {
    body = query.isError ? (
      <CandidatesError
        error={query.error}
        onRetry={retry}
        retrying={query.isFetching}
      />
    ) : (
      <CandidatesSkeleton />
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={filtered ? SearchX : Users}
        title={filtered ? tCommon('filters.empty') : t('empty.title')}
        description={
          filtered ? t('filteredEmpty.description') : t('empty.description')
        }
        action={
          filtered ? (
            <Button variant="outline" className="h-11" onClick={reset}>
              {tCommon('filters.reset')}
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = <CandidatesList items={items} />;
  }

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <CandidatesFilters
        filters={filters}
        options={options.data}
        canFilterPool={canFilterPool}
        canSearchContacts={canSearchContacts}
        searchText={search.text}
        searchTooShort={search.input.kind === 'TOO_SHORT'}
        onSearchText={search.setText}
        onChange={(patch) =>
          navigateCandidates(
            (current) => withCandidateFilters(current, patch),
            'replaceState',
          )
        }
        reset={
          filtered &&
          !emptyResult && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={reset}
            >
              {tCommon('filters.reset')}
            </Button>
          )
        }
      />
      <FilterBarResults
        aria-label={t('resultsLabel')}
        busy={query.isPlaceholderData}
      >
        <Card className="overflow-hidden p-0">{body}</Card>
      </FilterBarResults>
      {query.isError && query.data && (
        <CandidatesError
          error={query.error}
          onRetry={retry}
          retrying={query.isFetching}
        />
      )}
      <CandidatesPager
        count={items.length}
        refreshing={query.isPlaceholderData}
        hasNext={query.hasNextPage}
        loadingMore={query.isFetchingNextPage}
        onLoadMore={() => void query.fetchNextPage()}
      />
    </>
  );
}
