import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { StatisticsView } from '@/components/statistics/statistics-view';
import {
  statisticsOptionsQuery,
  statisticsFunnelQuery,
  statisticsSummaryQuery,
} from '@/lib/queries/statistics';
import { statisticsQuerySchema } from '@/lib/schemas/statistics';
import { hasAnyGrant } from '@/server/authz/can';
import type { ApiFieldError } from '@/lib/api-client';
import { NotFoundError, ValidationError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import {
  listStatisticsOptions,
  resolveStatisticsQuery,
} from '@/server/services/statistics';
import { getStatisticsFunnel } from '@/server/services/statistics-funnel';
import { getStatisticsSummary } from '@/server/services/statistics-summary';
import { requirePrivilegedSession } from '../../_lib/session';

export type StatisticsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export async function statisticsPage(
  { searchParams }: StatisticsPageProps,
  overview: boolean,
) {
  const ctx = await requirePrivilegedSession();
  if (!hasAnyGrant(ctx.auth, 'statistics.funnel.read')) notFound();
  const parsed = statisticsQuerySchema.safeParse(await searchParams);
  let errors: readonly ApiFieldError[] = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({
        path: `query.${issue.path.join('.')}`,
        code: 'invalid',
      }));
  const filters = parsed.success
    ? parsed.data
    : statisticsQuerySchema.parse({});
  const client = getQueryClient();
  const summary = async () => {
    if (!parsed.success) return;
    try {
      if (!overview) {
        await resolveStatisticsQuery(ctx, filters);
        return;
      }
      await client.fetchQuery({
        ...statisticsSummaryQuery(filters),
        queryFn: () => getStatisticsSummary(ctx, filters),
      });
    } catch (error) {
      if (error instanceof NotFoundError) notFound();
      if (error instanceof ValidationError) errors = error.errors;
      else
        logger.error(
          { err: describeError(error) },
          'statistics summary prefetch failed',
        );
    }
  };
  await Promise.all([
    client.prefetchQuery({
      ...statisticsOptionsQuery(),
      queryFn: () => listStatisticsOptions(ctx),
    }),
    summary(),
    (async () => {
      if (!overview || !parsed.success) return;
      try {
        await client.fetchQuery({
          ...statisticsFunnelQuery(filters),
          queryFn: () => getStatisticsFunnel(ctx, filters),
        });
      } catch (error) {
        if (error instanceof NotFoundError) notFound();
        if (error instanceof ValidationError) errors = error.errors;
        else
          logger.error(
            { err: describeError(error) },
            'statistics funnel prefetch failed',
          );
      }
    })(),
  ]);
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <StatisticsView
        initialFilters={filters}
        initialErrors={errors}
        overview={overview}
      />
    </HydrationBoundary>
  );
}
