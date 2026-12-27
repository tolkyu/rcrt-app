import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { parseCalendarUrl, weekOf } from '@/components/calendar/calendar-model';
import { CalendarBodySkeleton } from '@/components/calendar/calendar-skeleton';
import { CalendarToolbarSkeleton } from '@/components/calendar/calendar-toolbar';
import { CalendarView } from '@/components/calendar/calendar-view';
import { PageHeader } from '@/components/shell/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { grantStamp } from '@/lib/access-denial';
import { kyivDate } from '@/lib/kyiv-date';
import { queryKeys } from '@/lib/query-keys';
import { NotFoundError, UnauthenticatedError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import { listCalendar } from '@/server/services/calendar';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../_lib/session';
import { getVisibleVerticals } from '../_lib/verticals';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('calendar');
  return { title: t('metaTitle') };
}

const readUrl = (params: SearchParams) =>
  parseCalendarUrl((name) => {
    const value = params[name];
    return (Array.isArray(value) ? value[0] : value) ?? null;
  });

async function CalendarFallback({ params }: { params: SearchParams }) {
  const [t, tStates, ctx] = await Promise.all([
    getTranslations('calendar'),
    getTranslations('states'),
    requireSession(),
  ]);
  const { view, date } = readUrl(params);
  return (
    <div role="status" className="skeleton-delayed">
      <span className="sr-only">{tStates('loading')}</span>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        inlineActions
        actions={<span className="-my-2 size-11 md:hidden" />}
      />
      <CalendarToolbarSkeleton
        date={date ?? kyivDate(ctx.clock.now())}
        view={view}
      />
      <Skeleton className="mb-3 h-11 w-32 md:mb-4 md:h-15 md:w-full md:max-w-2xl" />
      {view !== 'week' && <Skeleton className="mb-4 h-14 w-full md:hidden" />}
      <CalendarBodySkeleton view={view} />
    </div>
  );
}

async function CalendarContent({ params }: { params: SearchParams }) {
  const ctx = await requireSession();
  const today = kyivDate(ctx.clock.now());
  const { date } = readUrl(params);
  const { from, to } = weekOf(date ?? today);
  const queryClient = getQueryClient();
  const [{ items: verticals }] = await Promise.all([
    getVisibleVerticals(),
    listCalendar(ctx, { from, to }).then(
      (calendar) => {
        queryClient.setQueryData(queryKeys.calendar(from, to), calendar);
      },
      (error: unknown) => {
        if (error instanceof NotFoundError) return;
        if (error instanceof UnauthenticatedError) return;
        logger.error({ err: describeError(error) }, 'calendar prefetch failed');
      },
    ),
  ]);
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'calendar' && query.state.status === 'success',
      })}
    >
      <CalendarView
        today={today}
        stamp={`${ctx.auth.userId}:${grantStamp(effectiveGrants(ctx.auth))}`}
        verticals={verticals.map(({ id, name }) => ({ id, name }))}
      />
    </HydrationBoundary>
  );
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  return (
    <Suspense fallback={<CalendarFallback params={params} />}>
      <CalendarContent params={params} />
    </Suspense>
  );
}
