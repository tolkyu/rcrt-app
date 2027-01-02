'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { SectionError } from '@/components/states/section-error';
import { ApiError, type ApiFieldError } from '@/lib/api-client';
import {
  statisticsOptionsQuery,
  statisticsSummaryQuery,
} from '@/lib/queries/statistics';
import { statisticsParams, statisticsSearch } from '@/lib/statistics-filters';
import type { StatisticsQuery } from '@/lib/schemas/statistics';
import { StatisticsCards } from './statistics-cards';
import { StatisticsFunnel } from './statistics-funnel';
import { StatisticsFilters } from './statistics-filters';

export function StatisticsView({
  initialFilters,
  initialErrors,
  overview,
}: {
  initialFilters: StatisticsQuery;
  initialErrors: readonly ApiFieldError[];
  overview: boolean;
}) {
  const t = useTranslations('statistics');
  const params = useSearchParams();
  const serialized = params.toString();
  const client = useQueryClient();
  const location = useRef(serialized);
  const [filters, setFilters] = useState(initialFilters);
  const [errors, setErrors] = useState(initialErrors);
  const [busy, setBusy] = useState(false);
  const [applyFailed, setApplyFailed] = useState(false);
  const [applyDenied, setApplyDenied] = useState(false);
  const failedDraft = useRef<Record<string, string> | null>(null);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const options = useQuery(statisticsOptionsQuery());
  const query = useQuery({
    ...statisticsSummaryQuery(filters),
    enabled: overview && errors.length === 0,
  });
  const [showLoading, setShowLoading] = useState(false);
  useEffect(() => {
    if (location.current === serialized) return;
    location.current = serialized;
    let active = true;
    import('@/lib/schemas/statistics')
      .then(({ statisticsQuerySchema }) => {
        if (!active) return;
        const result = statisticsQuerySchema.safeParse(
          statisticsParams(new URLSearchParams(serialized)),
        );
        if (result.success) {
          setErrors([]);
          setFilters(result.data);
        } else
          setErrors(
            result.error.issues.map((issue) => ({
              path: `query.${issue.path.join('.')}`,
              code: 'invalid',
            })),
          );
      })
      .catch(() => {
        if (active) setApplyFailed(true);
      });
    return () => {
      active = false;
    };
  }, [serialized]);
  const loading = query.isPending && errors.length === 0 && overview;
  useEffect(() => {
    const timer = setTimeout(() => setShowLoading(loading), loading ? 150 : 0);
    return () => clearTimeout(timer);
  }, [loading]);
  const apply = (input: Record<string, string>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setApplyFailed(false);
    failedDraft.current = input;
    const run = async () => {
      const { statisticsQuerySchema } =
        await import('@/lib/schemas/statistics');
      const parsed = statisticsQuerySchema.safeParse(input);
      if (!parsed.success) {
        setErrors(
          parsed.error.issues.map((issue) => ({
            path: `query.${issue.path.join('.')}`,
            code: 'invalid',
          })),
        );
        return;
      }
      await client.fetchQuery(statisticsSummaryQuery(parsed.data));
      if (!mounted.current) return;
      setErrors([]);
      setFilters(parsed.data);
      setApplyDenied(false);
      failedDraft.current = null;
      window.history.pushState(
        null,
        '',
        `${window.location.pathname}?${statisticsSearch(parsed.data)}`,
      );
    };
    run()
      .catch((error: unknown) => {
        if (!mounted.current) return;
        if (
          error instanceof ApiError &&
          error.status === 400 &&
          error.fieldErrors.length
        )
          setErrors(error.fieldErrors);
        else {
          if (
            error instanceof ApiError &&
            [401, 403, 404].includes(error.status)
          )
            setApplyDenied(true);
          setApplyFailed(true);
        }
      })
      .finally(() => {
        locked.current = false;
        if (mounted.current) setBusy(false);
      });
  };
  const denied =
    query.error instanceof ApiError &&
    [401, 403, 404].includes(query.error.status);
  const optionsDenied =
    options.error instanceof ApiError &&
    [401, 403, 404].includes(options.error.status);
  const data = denied || optionsDenied || applyDenied ? undefined : query.data;
  return (
    <div className="max-w-7xl">
      <StatisticsFilters
        key={serialized}
        initial={statisticsParams(params)}
        options={optionsDenied || applyDenied ? undefined : options.data}
        errors={errors}
        busy={busy}
        onApply={apply}
      />
      {options.isError && (
        <SectionError
          title={t('error')}
          retrying={options.isFetching}
          onRetry={() => {
            options.refetch().catch(() => setApplyFailed(true));
          }}
        />
      )}
      {(applyFailed || (query.isError && overview)) && (
        <SectionError
          title={t('error')}
          retrying={query.isFetching || busy}
          onRetry={() => {
            if (failedDraft.current) {
              apply(failedDraft.current);
              return;
            }
            setApplyFailed(false);
            query.refetch().catch(() => setApplyFailed(true));
          }}
        />
      )}
      {overview && data && <StatisticsCards data={data} />}
      {overview &&
        !data &&
        !query.isError &&
        !applyDenied &&
        errors.length === 0 && (
          <div
            className="grid min-h-40 gap-4 sm:grid-cols-3"
            role="status"
            aria-label={t('loading')}
          >
            {showLoading &&
              [1, 2, 3].map((key) => (
                <div key={key} className="bg-muted min-h-40 rounded-xl" />
              ))}
          </div>
        )}
      {overview && (
        <StatisticsFunnel
          filters={filters}
          enabled={errors.length === 0}
          denied={denied || optionsDenied || applyDenied}
        />
      )}
    </div>
  );
}
