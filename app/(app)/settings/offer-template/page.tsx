import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { OfferTemplateView } from '@/components/settings/offer-template-view';
import { offerTemplateClientMessages } from '@/lib/i18n/offer-template-messages';
import { queryKeys } from '@/lib/query-keys';
import { getQueryClient } from '@/server/query/query-client';
import { getOfferTemplate } from '@/server/services/offer-template';
import { requireSettingsSection } from '../../_lib/settings-section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings.offerTemplate');
  return { title: t('metaTitle') };
}

export default async function SettingsOfferTemplatePage() {
  const ctx = await requireSettingsSection('offerTemplate');
  const queryClient = getQueryClient();
  const [messages] = await Promise.all([
    getMessages(),
    queryClient.prefetchQuery({
      queryKey: queryKeys.settingsOfferTemplate(),
      queryFn: () => getOfferTemplate(ctx),
    }),
  ]);
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={offerTemplateClientMessages(messages)}
    >
      <HydrationBoundary
        state={dehydrate(queryClient, {
          shouldDehydrateQuery: (query) =>
            query.queryKey[0] === 'settings' &&
            query.state.status === 'success',
        })}
      >
        <OfferTemplateView />
      </HydrationBoundary>
    </NextIntlClientProvider>
  );
}
