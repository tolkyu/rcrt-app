import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { VerticalsView } from '@/components/settings/verticals-view';
import { queryKeys } from '@/lib/query-keys';
import { hasAnyGrant } from '@/server/authz/can';
import { getQueryClient } from '@/server/query/query-client';
import { listSettingsVerticals } from '@/server/services/vertical';
import { requireSettingsSection } from '../../_lib/settings-section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings.verticals');
  return { title: t('metaTitle') };
}

export default async function SettingsVerticalsPage() {
  const ctx = await requireSettingsSection('verticals');
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery({
    queryKey: queryKeys.settingsVerticals(),
    queryFn: () => listSettingsVerticals(ctx),
  });
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'settings' && query.state.status === 'success',
      })}
    >
      <VerticalsView
        canReadAudit={hasAnyGrant(ctx.auth, 'audit.read')}
        canManageUsers={hasAnyGrant(ctx.auth, 'settings.users.manage')}
        canSetAutoRouting={hasAnyGrant(
          ctx.auth,
          'settings.vertical_flags.manage',
        )}
      />
    </HydrationBoundary>
  );
}
