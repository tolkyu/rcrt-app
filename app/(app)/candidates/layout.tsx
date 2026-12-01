import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import { requireReadGrant } from '../_lib/require-read-grant';

/** The gate runs above the loading boundary (Finance gets a real 404, a withheld grant the 2FA step-up); the list strings ship only with this route. */
export default async function CandidatesLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireReadGrant('candidate.read');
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
