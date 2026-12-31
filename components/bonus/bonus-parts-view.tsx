'use client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { Coins } from 'lucide-react';
import { PageHeader } from '@/components/shell/page-header';
import { SectionError } from '@/components/states/section-error';
import { EmptyState } from '@/components/states/empty-state';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { BONUS_PART_STATES } from '@/lib/bonus-options';
import { bonusPartFilters } from '@/lib/bonus-part-filters';
import { formatBonusMoney } from '@/lib/bonus-amount';
import {
  bonusPartsQuery,
  bonusPartOptionsQuery,
} from '@/lib/queries/bonus-parts';
import { BonusPartsFilters } from './bonus-parts-filters';
import { BonusPartsRows } from './bonus-parts-rows';
import { BonusExportButton } from './bonus-export-button';
const PayoutPanel = lazy(() =>
  import('./bonus-payout-panel').then((module) => ({
    default: module.BonusPayoutPanel,
  })),
);
export function BonusPartsView({
  ownOnly,
  payout,
}: {
  ownOnly: boolean;
  payout?: { userId: string; currentMonth: string };
}) {
  const t = useTranslations('bonusParts');
  const params = useSearchParams();
  const filters = bonusPartFilters(
    new URLSearchParams(params.toString()),
    ownOnly,
  );
  const query = useInfiniteQuery(bonusPartsQuery(filters));
  const options = useQuery(bonusPartOptionsQuery());
  const denied =
    query.error instanceof ApiError &&
    [401, 403, 404].includes(query.error.status);
  const data = denied ? undefined : query.data;
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const totals = data?.pages[0]?.totals;
  const navigate = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('cursor');
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${next.size ? `?${next}` : ''}`,
    );
  };
  return (
    <div className="max-w-7xl">
      <PageHeader title={t('title')} />
      <h2 className="mb-6 text-xl font-semibold">{t('tab')}</h2>
      <BonusPartsFilters
        filters={filters}
        options={denied ? undefined : options.data}
        ownOnly={ownOnly}
        onChange={navigate}
      />
      {!denied && (
        <BonusExportButton key={JSON.stringify(filters)} filters={filters} />
      )}
      {options.isError && (
        <SectionError
          title={t('error')}
          onRetry={() => {
            void options.refetch();
          }}
          retrying={options.isFetching}
        />
      )}
      {totals && (
        <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {BONUS_PART_STATES.map((state) => (
            <div key={state} className="bg-surface rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">
                {t(`states.${state}`)}
              </dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums">
                {formatBonusMoney(totals[state].amountMinor)}{' '}
                <span className="text-sm">{t('currency')}</span>
              </dd>
              <dd className="text-muted-foreground mt-1 text-xs">
                {t('count', { count: totals[state].count })}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {query.isError && (
        <SectionError
          title={t('error')}
          onRetry={() => {
            void query.refetch();
          }}
          retrying={query.isFetching}
        />
      )}
      {!data && !query.isError ? (
        <p role="status" className="text-muted-foreground p-6">
          {t('loading')}
        </p>
      ) : data && items.length === 0 ? (
        <EmptyState icon={Coins} title={t('empty')} />
      ) : payout && !denied ? (
        <LoadBoundary
          fallback={
            <SectionError
              title={t('error')}
              onRetry={() => window.location.reload()}
            />
          }
        >
          <Suspense fallback={<p role="status">{t('loading')}</p>}>
            <PayoutPanel
              key={JSON.stringify(filters)}
              items={items}
              showRecipient={!ownOnly}
              {...payout}
            />
          </Suspense>
        </LoadBoundary>
      ) : (
        <BonusPartsRows items={items} showRecipient={!ownOnly} />
      )}
      {query.hasNextPage && (
        <Button
          className="mt-4"
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {query.isFetchingNextPage ? t('loading') : t('more')}
        </Button>
      )}
    </div>
  );
}
