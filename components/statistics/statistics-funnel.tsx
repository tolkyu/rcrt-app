'use client';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { SectionError } from '@/components/states/section-error';
import { ApiError } from '@/lib/api-client';
import { statisticsFunnelQuery } from '@/lib/queries/statistics';
import type { StatisticsQuery } from '@/lib/schemas/statistics';

export function StatisticsFunnel({
  filters,
  enabled,
  denied,
}: {
  filters: StatisticsQuery;
  enabled: boolean;
  denied: boolean;
}) {
  const t = useTranslations('statistics');
  const stages = useTranslations('candidates.stages');
  const query = useQuery({
    ...statisticsFunnelQuery(filters),
    enabled: enabled && !denied,
  });
  const [showLoading, setShowLoading] = useState(false);
  const loading = query.isPending && enabled && !denied;
  useEffect(() => {
    const timer = setTimeout(() => setShowLoading(loading), loading ? 150 : 0);
    return () => clearTimeout(timer);
  }, [loading]);
  const forbidden =
    query.error instanceof ApiError &&
    [401, 403, 404].includes(query.error.status);
  const data = denied || forbidden ? undefined : query.data;
  return (
    <section
      aria-label={t('funnel')}
      className="bg-surface mt-6 min-h-[34rem] rounded-xl border p-5"
    >
      <h2 className="mb-6 text-lg font-semibold">{t('funnel')}</h2>
      {query.isError && !denied && (
        <SectionError
          title={t('error')}
          retrying={query.isFetching}
          onRetry={() => {
            query.refetch().catch(() => setShowLoading(false));
          }}
        />
      )}
      {data &&
        (data.base === 0 ? (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        ) : (
          <ol className="space-y-4">
            {data.steps.map(({ stage, value }) => {
              const percent = Math.round((value / data.base) * 100);
              return (
                <li key={stage} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                    <span>{stages(stage)}</span>
                    <span className="tabular-nums">
                      {value.toLocaleString('uk-UA')}{' '}
                      <span className="text-muted-foreground">
                        {t('funnelShare', { value: percent })}
                      </span>
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="bg-muted h-2 overflow-hidden rounded-full"
                  >
                    <div
                      className="bg-primary h-full rounded-full"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        ))}
      {loading && (
        <div
          role="status"
          aria-label={t('loading')}
          className="min-h-[28rem] space-y-4"
        >
          {showLoading &&
            Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="bg-muted h-10 rounded" />
            ))}
        </div>
      )}
    </section>
  );
}
