import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { candidateFormClientMessages } from '@/lib/i18n/candidate-form-messages';
import { hasAnyGrant } from '@/server/authz/can';
import { requireSession } from '../../_lib/session';

export default async function NewCandidateLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await requireSession();
  if (!hasAnyGrant(ctx.auth, 'candidate.create')) notFound();
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={candidateFormClientMessages(await getMessages())}
    >
      {children}
    </NextIntlClientProvider>
  );
}
