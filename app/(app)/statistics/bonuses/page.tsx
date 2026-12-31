import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { BonusPartsView } from '@/components/bonus/bonus-parts-view';
import { kyivDate } from '@/lib/kyiv-date';
import { bonusPartFilters } from '@/lib/bonus-part-filters';
import {
  bonusPartsQuery,
  bonusPartOptionsQuery,
} from '@/lib/queries/bonus-parts';
import { hasAnyGrant } from '@/server/authz/can';
import { getQueryClient } from '@/server/query/query-client';
import {
  listBonusPartsFor,
  listBonusPartOptions,
} from '@/server/services/bonus-parts';
import { requirePrivilegedSession } from '../../_lib/session';
export async function generateMetadata() {
  const t = await getTranslations('bonusParts');
  return { title: t('title') };
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requirePrivilegedSession();
  if (!hasAnyGrant(ctx.auth, 'bonus.read')) notFound();
  const ownOnly = ctx.auth.grants
    .get('bonus.read')!
    .every(({ scope }) => scope.kind === 'OWN');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams))
    if (typeof value === 'string') params.set(key, value);
  const filters = bonusPartFilters(params, ownOnly);
  const client = getQueryClient();
  await Promise.all([
    client.prefetchInfiniteQuery({
      ...bonusPartsQuery(filters),
      queryFn: () => listBonusPartsFor(ctx, filters),
    }),
    client.prefetchQuery({
      ...bonusPartOptionsQuery(),
      queryFn: () => listBonusPartOptions(ctx),
    }),
  ]);
  return (
    <HydrationBoundary state={dehydrate(client)}>
      <BonusPartsView
        ownOnly={ownOnly}
        payout={
          hasAnyGrant(ctx.auth, 'bonus.mark_paid')
            ? {
                userId: ctx.auth.userId,
                currentMonth: kyivDate(ctx.clock.now()).slice(0, 7),
              }
            : undefined
        }
      />
    </HydrationBoundary>
  );
}
