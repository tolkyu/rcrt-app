import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { BoardSkeleton } from '@/components/applications/board/board-skeleton';
import { BoardView } from '@/components/applications/board/board-view';
import { CandidatesViewSwitch } from '@/components/candidates/candidates-view-switch';
import { PageHeader } from '@/components/shell/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { parseBoardUrl, resolveBoardVertical } from '@/lib/application-board';
import { queryKeys } from '@/lib/query-keys';
import { PREFERENCE_COOKIES } from '@/lib/preference-cookie';
import { safeReturnPath } from '@/server/auth/safe-redirect';
import { hasAnyGrant } from '@/server/authz/can';
import { NotFoundError, UnauthenticatedError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import { listApplicationBoard } from '@/server/services/application-board';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../../_lib/session';
import { getVisibleVerticals } from '../../_lib/verticals';
import { createCandidateAction } from '../_lib/create-action';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('candidates.board');
  return { title: t('metaTitle') };
}

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

async function BoardFallback() {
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
      <CandidatesViewSwitch current="board" />
      <div className="mb-4 flex flex-col gap-1">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-10 w-56 max-md:h-11 max-md:w-full pointer-coarse:h-11" />
      </div>
      <BoardSkeleton />
    </div>
  );
}

async function BoardContent({ params }: { params: SearchParams }) {
  const ctx = await requireSession();
  if (!hasAnyGrant(ctx.auth, 'application.read')) {
    if (!ctx.auth.mfaWithheld.has('application.read')) notFound();
    const target = safeReturnPath(
      (await headers()).get('x-pathname'),
      '/candidates/board',
    );
    redirect(`/mfa/verify?next=${encodeURIComponent(target)}`);
  }
  const [{ items: verticals }, cookieStore, createAction] = await Promise.all([
    getVisibleVerticals(),
    cookies(),
    createCandidateAction(),
  ]);
  const url = parseBoardUrl({
    get: (name) => first(params[name]) ?? null,
  });
  const verticalId = resolveBoardVertical(verticals, [
    url.vertical,
    cookieStore.get(PREFERENCE_COOKIES.vertical)?.value,
  ]);
  if (!verticalId) notFound();
  const filters = {
    verticalId,
    ...(url.vacancy ? { vacancyId: url.vacancy } : {}),
    mine: url.mine,
  };
  const queryClient = getQueryClient();
  await listApplicationBoard(ctx, filters).then(
    (board) => {
      queryClient.setQueryData(queryKeys.applicationBoard(filters), board);
    },
    (error: unknown) => {
      if (error instanceof NotFoundError) return;
      if (error instanceof UnauthenticatedError) return;
      logger.error({ err: describeError(error) }, 'board prefetch failed');
    },
  );
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'applications' &&
          query.state.status === 'success',
      })}
    >
      <BoardView
        actorId={ctx.auth.userId}
        grants={effectiveGrants(ctx.auth)}
        verticals={verticals}
        defaultVerticalId={verticalId}
        createAction={createAction}
        viewSwitch={<CandidatesViewSwitch current="board" />}
      />
    </HydrationBoundary>
  );
}

export default async function CandidatesBoardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <Suspense fallback={<BoardFallback />}>
      <BoardContent params={await searchParams} />
    </Suspense>
  );
}
