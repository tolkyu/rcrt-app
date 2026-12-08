import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { candidateCardReturnPath } from '@/lib/candidate-card-location';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { safeReturnPath } from '@/server/auth/safe-redirect';
import { hasAnyGrant } from '@/server/authz/can';
import { requireSession } from '../_lib/session';

export default async function CandidatesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await requireSession();
  if (!hasAnyGrant(ctx.auth, 'candidate.read')) {
    if (!ctx.auth.mfaWithheld.has('candidate.read')) notFound();
    const target = safeReturnPath((await headers()).get('x-pathname'), '');
    const next = candidateCardReturnPath(target) ?? target;
    redirect(
      next ? `/mfa/verify?next=${encodeURIComponent(next)}` : '/mfa/verify',
    );
  }
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={candidatesClientMessages(await getMessages())}
    >
      {children}
    </NextIntlClientProvider>
  );
}
