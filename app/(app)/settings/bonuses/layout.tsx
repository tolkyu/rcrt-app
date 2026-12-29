import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { bonusClientMessages } from '@/lib/i18n/bonus-messages';

export default async function BonusesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const messages = await getMessages();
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
