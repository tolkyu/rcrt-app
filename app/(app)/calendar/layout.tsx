import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { calendarClientMessages } from '@/lib/i18n/calendar-messages';
import { safeReturnPath } from '@/server/auth/safe-redirect';
import { hasAnyGrant } from '@/server/authz/can';
import { requireSession } from '../_lib/session';

export default async function CalendarLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await requireSession();
  if (!hasAnyGrant(ctx.auth, 'application.read')) {
    if (!ctx.auth.mfaWithheld.has('application.read')) notFound();
    const target = safeReturnPath(
      (await headers()).get('x-pathname'),
      '/calendar',
    );
    redirect(`/mfa/verify?next=${encodeURIComponent(target)}`);
  }
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={calendarClientMessages(await getMessages())}
    >
      {children}
    </NextIntlClientProvider>
  );
}
