import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UsersView } from '@/components/settings/users-view';
import { queryKeys } from '@/lib/query-keys';
import {
  parseDrawerUser,
  parseUserSearch,
  userFilterValues,
  userSearchParams,
} from '@/lib/user-filters';
import { hasAnyGrant } from '@/server/authz/can';
import { NotFoundError } from '@/server/http/errors';
import { describeError, logger } from '@/server/observability/logger';
import { getQueryClient } from '@/server/query/query-client';
import { getUserDetail, listUserPage } from '@/server/services/user';
import { listSettingsVerticals } from '@/server/services/vertical';
import { requireSettingsSection } from '../../_lib/settings-section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings.users');
  return { title: t('metaTitle') };
}

export default async function SettingsUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, params] = await Promise.all([
    requireSettingsSection('users'),
    searchParams,
  ]);
  const search = parseUserSearch(params);
  const drawerUser = parseDrawerUser(params);
  const filters = userFilterValues(search);
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchInfiniteQuery({
      queryKey: queryKeys.settingsUsers(filters),
      initialPageParam: null as string | null,
      queryFn: () => listUserPage(ctx, search),
    }),
    hasAnyGrant(ctx.auth, 'settings.verticals.manage') &&
      queryClient.prefetchQuery({
        queryKey: queryKeys.settingsVerticals(),
        queryFn: () => listSettingsVerticals(ctx),
      }),
    drawerUser &&
      getUserDetail(ctx, drawerUser).then(
        (detail) =>
          queryClient.setQueryData(queryKeys.settingsUser(drawerUser), detail),
        (error: unknown) => {
          if (error instanceof NotFoundError) return;
          logger.error(
            { err: describeError(error) },
            'user drawer prefetch failed',
          );
        },
      ),
  ]);
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'settings' && query.state.status === 'success',
      })}
    >
      <UsersView
        key={userSearchParams(search).toString()}
        currentUserId={ctx.auth.userId}
        canListVerticals={hasAnyGrant(ctx.auth, 'settings.verticals.manage')}
        canReadAudit={hasAnyGrant(ctx.auth, 'audit.read')}
      />
    </HydrationBoundary>
  );
}
