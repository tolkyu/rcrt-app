import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { KpiRow } from '@/components/dashboard/kpi-row';
import { MyTasks } from '@/components/home/my-tasks';
import { PageHeader } from '@/components/shell/page-header';
import { teamLeadHomeMessages } from '@/lib/i18n/home-messages';
import { dashboardKpiQuery } from '@/lib/queries/dashboard';
import { myTasksQuery } from '@/lib/queries/tasks';
import { hasAnyGrant } from '@/server/authz/can';
import { getQueryClient } from '@/server/query/query-client';
import { getDashboardKpi } from '@/server/services/dashboard';
import {
  canDecideTasks,
  hasTaskScopes,
  listMyTasks,
} from '@/server/services/tasks';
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
  const hasRoleTasks = hasTaskScopes(ctx.auth);
  const [decisionMessages] = await Promise.all([
    canDecideTasks(ctx.auth)
      ? getMessages().then(teamLeadHomeMessages)
      : undefined,
    queryClient.prefetchQuery({
      queryKey: dashboardKpiQuery().queryKey,
      queryFn: () => getDashboardKpi(ctx),
    }),
    queryClient.prefetchQuery({
      queryKey: myTasksQuery().queryKey,
      queryFn: () => listMyTasks(ctx),
    }),
  ]);
  const loaded = queryClient.getQueryState(myTasksQuery().queryKey);
  const showTasks =
    hasRoleTasks ||
    loaded?.status === 'error' ||
    (loaded?.data?.items.length ?? 0) > 0;
  const tasks = <MyTasks />;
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
                {decisionMessages ? (
                  <NextIntlClientProvider
                    locale="uk"
                    timeZone="Europe/Kyiv"
                    messages={decisionMessages}
                  >
                    {tasks}
                  </NextIntlClientProvider>
                ) : (
                  tasks
                )}
              </div>
            </div>
          )}
        </div>
      </HydrationBoundary>
    </>
  );
}
