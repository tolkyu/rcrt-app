import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { CandidatesView } from '@/components/candidates/candidates-view';
import { PageHeader } from '@/components/shell/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import {
  candidateApiFilters,
  parseCandidatePageFilters,
  withoutHiddenPoolFilter,
} from '@/lib/candidate-filters';
import {
  candidateFilterOptionsQuery,
  candidatesQuery,
} from '@/lib/queries/candidates';
import { canSeeCandidatePool } from '@/server/authz/candidate-scope';
import { hasAnyGrant } from '@/server/authz/can';
import { NotFoundError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import {
  getCandidateFilterOptions,
  listCandidatePage,
} from '@/server/services/candidate';
import { requireSession } from '../_lib/session';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('candidates');
  return { title: t('metaTitle') };
}

async function CandidatesFallback() {
  const [t, tStates] = await Promise.all([
    getTranslations('candidates.list'),
    getTranslations('states'),
  ]);
  return (
    <div role="status" className="skeleton-delayed">
      <span className="sr-only">{tStates('loading')}</span>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <Skeleton className="mb-4 h-40 w-full" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}

const logFailure = (message: string) => (error: unknown) => {
  // A role without candidate access ends in the layout's 404; the client query retries anything else and the log carries no ids or PII.
  if (error instanceof NotFoundError) return;
  logger.error({ err: describeError(error) }, message);
};

async function CandidatesContent({ params }: { params: SearchParams }) {
  const ctx = await requireSession();
  const canFilterPool = canSeeCandidatePool(ctx.auth);
  const filters = candidateApiFilters(
    withoutHiddenPoolFilter(parseCandidatePageFilters(params), canFilterPool),
  );
  const queryClient = getQueryClient();
  await Promise.all([
    listCandidatePage(ctx, filters).then((page) => {
      queryClient.setQueryData(candidatesQuery(filters).queryKey, {
        pages: [page],
        pageParams: [null],
      });
    }, logFailure('candidate list prefetch failed')),
    getCandidateFilterOptions(ctx).then((options) => {
      queryClient.setQueryData(candidateFilterOptionsQuery().queryKey, options);
    }, logFailure('candidate filter options prefetch failed')),
  ]);
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'candidates' &&
          query.state.status === 'success',
      })}
    >
      <CandidatesView
        canSearchContacts={hasAnyGrant(ctx.auth, 'candidate.contacts.read')}
        canFilterPool={canFilterPool}
      />
    </HydrationBoundary>
  );
}

/** «Кандидати» (STORY-CAND-04-1): the first page and the filter options are prefetched on the server; the layout above already enforced `candidate.read`. */
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <Suspense fallback={<CandidatesFallback />}>
      <CandidatesContent params={await searchParams} />
    </Suspense>
  );
}
