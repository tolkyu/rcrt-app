import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { BonusPositionsView } from '@/components/bonus/bonus-positions-view';
import { PREFERENCE_COOKIES } from '@/lib/preference-cookie';
import {
  bonusLaunchQuery,
  bonusPositionsQuery,
  bonusRequestsQuery,
  type BonusRequestMode,
} from '@/lib/queries/bonus';
import { isPhoneUserAgent } from '@/lib/user-agent';
import { resolveVerticalFilter } from '@/lib/vertical-filter';
import { can, hasAnyGrant } from '@/server/authz/can';
import type { VerticalId } from '@/server/authz/types';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import { listPositionBonuses } from '@/server/services/bonus';
import { getBonusLaunch } from '@/server/services/bonus-launch';
import { listBonusChangeRequests } from '@/server/services/bonus-requests';
import { requireSettingsSection } from '../../_lib/settings-section';
import { getVisibleVerticals } from '../../_lib/verticals';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('bonus');
  return { title: t('title') };
}

export default async function SettingsBonusesPage() {
  const ctx = await requireSettingsSection('bonuses');
  const queryClient = getQueryClient();
  const requestMode: BonusRequestMode | null = hasAnyGrant(
    ctx.auth,
    'bonus.amount.decide',
  )
    ? 'decide'
    : hasAnyGrant(ctx.auth, 'bonus.amount.request')
      ? 'request'
      : null;
  const canEdit = hasAnyGrant(ctx.auth, 'settings.bonus_schemes.manage');
  const [cookieStore, headerStore, visible] = await Promise.all([
    cookies(),
    headers(),
    getVisibleVerticals(),
    listPositionBonuses(ctx, {}).then(
      (list) => queryClient.setQueryData(bonusPositionsQuery().queryKey, list),
      (error: unknown) =>
        logger.error(
          { err: describeError(error) },
          'bonus position list prefetch failed',
        ),
    ),
    requestMode &&
      listBonusChangeRequests(
        ctx,
        requestMode === 'decide'
          ? { status: 'PENDING' }
          : { requestsOnly: 'true' },
      ).then(
        (page) =>
          queryClient.setQueryData(bonusRequestsQuery(requestMode).queryKey, {
            pages: [page],
            pageParams: [null],
          }),
        (error: unknown) =>
          logger.error(
            { err: describeError(error) },
            'bonus request list prefetch failed',
          ),
      ),
    canEdit &&
      getBonusLaunch(ctx).then(
        (launch) =>
          queryClient.setQueryData(bonusLaunchQuery().queryKey, launch),
        (error: unknown) =>
          logger.error(
            { err: describeError(error) },
            'bonus launch prefetch failed',
          ),
      ),
  ]);
  const managed = visible.items.filter((entry) =>
    can(ctx.auth, 'bonus.amount.read', {
      type: 'vertical',
      id: entry.id as VerticalId,
    }),
  );
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'bonus' && query.state.status === 'success',
      })}
    >
      <BonusPositionsView
        managedVerticals={managed}
        canEdit={canEdit}
        requestMode={requestMode}
        initialLayout={
          isPhoneUserAgent(headerStore.get('user-agent')) ? 'cards' : 'table'
        }
        defaultVertical={resolveVerticalFilter(
          cookieStore.get(PREFERENCE_COOKIES.vertical)?.value,
          managed,
        )}
      />
    </HydrationBoundary>
  );
}
