import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { cookies } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers/app-providers';
import { AppShell } from '@/components/shell/app-shell';
import { visibleNavItems } from '@/lib/nav';
import { PREFERENCE_COOKIES } from '@/lib/preference-cookie';
import { queryKeys } from '@/lib/query-keys';
import { parseTheme } from '@/lib/theme';
import { resolveVerticalFilter } from '@/lib/vertical-filter';
import { getQueryClient } from '@/server/query/query-client';
import { getMe } from '@/server/services/me';
import { requireSession } from './_lib/session';
import { getVisibleVerticals } from './_lib/verticals';

const CLIENT_NAMESPACES = [
  'common',
  'shell',
  'nav',
  'theme',
  'states',
  'dashboard',
  'profile',
  'settings',
  'vacancies',
  'form',
] as const;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireSession();
  const queryClient = getQueryClient();
  const [cookieStore, messages, { items: verticals, readable }, me] =
    await Promise.all([
      cookies(),
      getMessages(),
      getVisibleVerticals(),
      queryClient.fetchQuery({
        queryKey: queryKeys.me(),
        queryFn: () => getMe(ctx),
      }),
    ]);
  if (readable)
    queryClient.setQueryData(queryKeys.verticals(), { items: verticals });
  const grantIds = new Set(ctx.auth.grants.keys());
  const navIds = visibleNavItems(grantIds).map((item) => item.id);
  const clientMessages = {
    ...Object.fromEntries(
      CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
    ),
    candidates: { stages: messages.candidates?.stages },
    applications: {
      owner: messages.applications?.owner,
      routing: messages.applications?.routing,
      probation: {
        daysLeft: messages.applications?.probation?.daysLeft,
        lastDay: messages.applications?.probation?.lastDay,
        overdue: messages.applications?.probation?.overdue,
      },
      pipeline: {
        interview: {
          noShowCandidate:
            messages.applications?.pipeline?.interview?.noShowCandidate,
          noShowTl: messages.applications?.pipeline?.interview?.noShowTl,
        },
      },
    },
  };

  return (
    <NextIntlClientProvider
      locale="uk"
      timeZone="Europe/Kyiv"
      messages={clientMessages}
    >
      <AppProviders
        key={`${ctx.auth.userId}:${ctx.identity.sessionId}`}
        theme={parseTheme(cookieStore.get(PREFERENCE_COOKIES.theme)?.value)}
      >
        <HydrationBoundary state={dehydrate(queryClient)}>
          <AppShell
            searchGrants={me.grants}
            navIds={navIds}
            verticals={verticals}
            verticalFilter={resolveVerticalFilter(
              cookieStore.get(PREFERENCE_COOKIES.vertical)?.value,
              verticals,
            )}
            initialCollapsed={
              cookieStore.get(PREFERENCE_COOKIES.sidebar)?.value === 'collapsed'
            }
            search={
              grantIds.has('candidate.read') || grantIds.has('vacancy.read')
            }
          >
            {children}
          </AppShell>
        </HydrationBoundary>
      </AppProviders>
    </NextIntlClientProvider>
  );
}
