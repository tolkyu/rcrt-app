import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { bonusClientMessages } from '@/lib/i18n/bonus-messages';
import { requireSettingsSection } from '../../_lib/settings-section';

export default async function BonusesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [messages] = await Promise.all([
    getMessages(),
    requireSettingsSection('bonuses'),
  ]);
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={bonusClientMessages(messages)}
    >
      {children}
    </NextIntlClientProvider>
  );
}
