import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { CandidatesListSkeleton } from '@/components/candidates/candidates-list-skeleton';
import { CandidatesView } from '@/components/candidates/candidates-view';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { hasAnyGrant } from '@/server/authz/can';
import { canSeeCandidatePool } from '@/server/authz/candidate-scope';
import { NotFoundError, UnauthenticatedError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import {
  getCandidateFilterOptions,
  listCandidatePage,
} from '@/server/services/candidate';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../_lib/session';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('candidates');
  return { title: t('metaTitle') };
}

async function createCandidateAction() {
  const [ctx, t] = await Promise.all([
    requireSession(),
    getTranslations('candidates.actions'),
  ]);
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) return undefined;
  return (
    <Button asChild className="h-11 w-full md:h-10 md:w-auto">
      <Link href="/candidates/new">{t('create')}</Link>
    </Button>
  );
}

async function CandidatesFallback() {
  const [t, tStates, createAction] = await Promise.all([
    getTranslations('candidates.list'),
    getTranslations('states'),
    createCandidateAction(),
  ]);
  return (
    <div role="status" className="skeleton-delayed">
      <span className="sr-only">{tStates('loading')}</span>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        primary={createAction}
      />
      <Skeleton className="mb-4 h-40 w-full" />
      <Card className="overflow-hidden p-0">
        <CandidatesListSkeleton />
      </Card>
    </div>
  );
}

const logFailure = (message: string) => (error: unknown) => {
  if (error instanceof NotFoundError) return;
  if (error instanceof UnauthenticatedError && error.code === 'MFA_REQUIRED')
    return;
  logger.error({ err: describeError(error) }, message);
};

async function CandidatesContent({ params }: { params: SearchParams }) {
  const ctx = await requireSession();
  const canFilterPool = canSeeCandidatePool(ctx.auth);
  const filters = candidateApiFilters(
    withoutHiddenPoolFilter(parseCandidatePageFilters(params), canFilterPool),
  );
  const queryClient = getQueryClient();
  const [createAction] = await Promise.all([
    createCandidateAction(),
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
        grants={effectiveGrants(ctx.auth)}
        canSearchContacts={hasAnyGrant(ctx.auth, 'candidate.contacts.read')}
        canFilterPool={canFilterPool}
        createAction={createAction}
      />
    </HydrationBoundary>
  );
}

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
