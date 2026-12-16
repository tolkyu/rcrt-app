import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { KpiRow } from '@/components/dashboard/kpi-row';
import { PageHeader } from '@/components/shell/page-header';
import { dashboardKpiQuery } from '@/lib/queries/dashboard';
import { hasAnyGrant } from '@/server/authz/can';
import { getQueryClient } from '@/server/query/query-client';
import { getDashboardKpi } from '@/server/services/dashboard';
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
  await queryClient.prefetchQuery({
    queryKey: dashboardKpiQuery().queryKey,
    queryFn: () => getDashboardKpi(ctx),
  });
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <HydrationBoundary
        state={dehydrate(queryClient, {
          shouldDehydrateQuery: (query) => query.state.status === 'success',
        })}
      >
        <KpiRow />
      </HydrationBoundary>
    </>
  );
}
