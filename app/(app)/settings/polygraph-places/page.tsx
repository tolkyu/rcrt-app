import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PolygraphPlacesView } from '@/components/settings/polygraph-places-view';
import { queryKeys } from '@/lib/query-keys';
import { getQueryClient } from '@/server/query/query-client';
import { listPolygraphLocations } from '@/server/services/polygraph-location';
import { requireSettingsSection } from '../../_lib/settings-section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings.polygraphPlaces');
  return { title: t('metaTitle') };
}

export default async function SettingsPolygraphPlacesPage() {
  const ctx = await requireSettingsSection('polygraphPlaces');
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery({
    queryKey: queryKeys.settingsPolygraphLocations(),
    queryFn: () => listPolygraphLocations(ctx),
  });
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'settings' && query.state.status === 'success',
      })}
    >
      <PolygraphPlacesView />
    </HydrationBoundary>
  );
}
