import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { bonusPartsMessages } from '@/lib/i18n/bonus-parts-messages';
import { hasAnyGrant } from '@/server/authz/can';
import { requirePrivilegedSession } from '../../_lib/session';
export default async function Layout({ children }: { children: ReactNode }) {
  const [ctx, messages] = await Promise.all([
    requirePrivilegedSession(),
    getMessages(),
  ]);
  if (!hasAnyGrant(ctx.auth, 'bonus.read')) notFound();
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={bonusPartsMessages(messages)}
    >
      {children}
    </NextIntlClientProvider>
  );
}
