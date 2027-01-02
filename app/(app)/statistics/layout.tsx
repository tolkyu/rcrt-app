import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { StatisticsTabs } from '@/components/statistics/statistics-tabs';
import { hasAnyGrant } from '@/server/authz/can';
import { requirePrivilegedSession } from '../_lib/session';

export default async function Layout({ children }: { children: ReactNode }) {
  const [ctx, messages, t] = await Promise.all([
    requirePrivilegedSession(),
    getMessages(),
    getTranslations('statistics'),
  ]);
  if (!hasAnyGrant(ctx.auth, 'statistics.funnel.read')) notFound();
  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={{
        statistics: messages.statistics,
        candidates: { stages: messages.candidates.stages },
        common: messages.common,
        states: messages.states,
      }}
    >
      <PageHeader title={t('title')} />
      <Suspense>
        <StatisticsTabs />
      </Suspense>
      {children}
    </NextIntlClientProvider>
  );
}
