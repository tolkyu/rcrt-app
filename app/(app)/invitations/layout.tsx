import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { inviterPairsOf } from '@/server/authz/invite-scope';
import { requireSession } from '../_lib/session';

const NAMESPACES = [
  'common',
  'states',
  'form',
  'settings',
  'invitations',
] as const;

export default async function InvitationsLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [ctx, messages] = await Promise.all([requireSession(), getMessages()]);
  if (inviterPairsOf(ctx.auth).length === 0) notFound();
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={Object.fromEntries(
        NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
      )}
    >
      {children}
    </NextIntlClientProvider>
  );
}
