'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { SectionError } from '@/components/states/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { dashboardKpiQuery } from '@/lib/queries/dashboard';
import { meQuery } from '@/lib/queries/me';
import type { DashboardKpi } from '@/lib/schemas/dashboard';
import { cn } from '@/lib/utils';

type TileId = keyof DashboardKpi;

const TILES: readonly { id: TileId; href: string | null }[] = [
  { id: 'candidates', href: null },
  { id: 'openVacancies', href: '/vacancies?status=OPEN' },
  { id: 'interviews', href: '/candidates?stage=TL_INTERVIEW' },
  { id: 'startedThisMonth', href: null },
];

const TILE_BOX =
  'border-border bg-surface flex min-h-24 flex-col justify-between gap-2 rounded-xl border p-4';

function KpiRowSkeleton() {
  return (
    <div
      role="status"
      className="skeleton-delayed grid grid-cols-2 gap-3 md:grid-cols-4"
    >
      {TILES.map(({ id }) => (
        <Skeleton key={id} className="h-24 rounded-xl" />
      ))}
    </div>
  );
}

export function KpiRowLoading() {
  const { data: me } = useQuery(meQuery());
  const shown = me?.grants.some(
    ({ permission }) => permission === 'dashboard.kpi.read',
  );
  return shown ? <KpiRowSkeleton /> : null;
}

export function KpiRow() {
  const t = useTranslations('dashboard');
  const query = useQuery(dashboardKpiQuery());
  if (query.isPending)
    return (
      <>
        <span className="sr-only" role="status">
          {t('loading')}
        </span>
        <KpiRowSkeleton />
      </>
    );
  if (query.isError)
    return (
      <SectionError
        title={t('failedTitle')}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        className="border-border bg-surface rounded-xl border py-6"
      />
    );
  const counts = query.data;
  return (
    <ul
      aria-label={t('kpiLabel')}
      className="grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-4"
    >
      {TILES.map(({ id, href }) => {
        const count = counts[id];
        if (count === null) return null;
        const body = (
          <>
            <span className="text-muted-foreground text-sm">
              {t(`tiles.${id}`)}
            </span>
            <span className="text-foreground text-3xl font-semibold tabular-nums">
              {count}
            </span>
          </>
        );
        return (
          <li key={id} className="flex">
            {href ? (
              <Link
                href={href}
                className={cn(
                  TILE_BOX,
                  'hover:bg-surface-muted focus-visible:outline-ring w-full transition-colors duration-120 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid',
                )}
              >
                {body}
              </Link>
            ) : (
              <div className={cn(TILE_BOX, 'w-full')}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
