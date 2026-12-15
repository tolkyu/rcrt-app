import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { candidateFormClientMessages } from '@/lib/i18n/candidate-form-messages';

export default async function EditCandidateLayout({
  children,
}: {
  children: ReactNode;
}) {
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
