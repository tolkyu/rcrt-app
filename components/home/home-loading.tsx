'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { KpiRowSkeleton } from '@/components/dashboard/kpi-row';
import { PageHeader } from '@/components/shell/page-header';
import { meQuery } from '@/lib/queries/me';
import { HomeColumn } from './home-column';
import { MyTasksSkeleton } from './my-tasks';

export function HomeLoading() {
  const t = useTranslations('dashboard');
  const { data: me } = useQuery({ ...meQuery(), enabled: false });
  const granted = new Set(me?.grants.map(({ permission }) => permission));
  if (granted.has('dashboard.kpi.read')) return <KpiRowSkeleton />;
  if (!granted.has('application.read')) return null;
  return (
    <>
      <PageHeader title={t('title')} />
      <HomeColumn alone>
        <span className="sr-only" role="status">
          {t('tasks.loading')}
        </span>
        <MyTasksSkeleton />
      </HomeColumn>
    </>
  );
}
