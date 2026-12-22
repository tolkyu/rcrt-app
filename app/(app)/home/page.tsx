import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { KpiRow } from '@/components/dashboard/kpi-row';
import { MyTasks } from '@/components/home/my-tasks';
import { PageHeader } from '@/components/shell/page-header';
import { dashboardKpiQuery } from '@/lib/queries/dashboard';
import { myTasksQuery } from '@/lib/queries/tasks';
import { hasAnyGrant } from '@/server/authz/can';
import { getQueryClient } from '@/server/query/query-client';
import { getDashboardKpi } from '@/server/services/dashboard';
import { hasTaskScopes, listMyTasks } from '@/server/services/tasks';
import { requireSession } from '../_lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('metaTitle') };
}

export default async function HomePage() {
  const [ctx, t] = await Promise.all([
    requireSession(),
    getTranslations('dashboard'),
  ]);
  if (!hasAnyGrant(ctx.auth, 'application.read')) notFound();
  const queryClient = getQueryClient();
  const showTasks = hasTaskScopes(ctx.auth);
  await Promise.all([
    queryClient.prefetchQuery({
      queryKey: dashboardKpiQuery().queryKey,
      queryFn: () => getDashboardKpi(ctx),
    }),
    showTasks
      ? queryClient.prefetchQuery({
          queryKey: myTasksQuery().queryKey,
          queryFn: () => listMyTasks(ctx),
        })
      : undefined,
  ]);
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <HydrationBoundary
        state={dehydrate(queryClient, {
          shouldDehydrateQuery: (query) => query.state.status === 'success',
        })}
      >
        <div className="flex flex-col gap-6">
          <KpiRow />
          {showTasks && (
            <div className="order-first grid grid-cols-[minmax(0,1fr)] gap-6 lg:order-none lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <MyTasks />
              </div>
            </div>
          )}
        </div>
      </HydrationBoundary>
    </>
  );
}
