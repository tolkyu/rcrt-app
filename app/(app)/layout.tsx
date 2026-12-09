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

/** Client components below the shell read only these namespaces (perf plan §7: per-namespace messages). */
const CLIENT_NAMESPACES = [
  'common',
  'shell',
  'nav',
  'theme',
  'states',
  'profile',
  'settings',
  'vacancies',
  'form',
] as const;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireSession();
  const queryClient = getQueryClient();
  const [cookieStore, messages, { items: verticals, readable }] =
    await Promise.all([
      cookies(),
      getMessages(),
      getVisibleVerticals(),
      queryClient.prefetchQuery({
        queryKey: queryKeys.me(),
        queryFn: () => getMe(ctx),
      }),
    ]);
  if (readable)
    queryClient.setQueryData(queryKeys.verticals(), { items: verticals });
  const grantIds = new Set(ctx.auth.grants.keys());
  const navIds = visibleNavItems(grantIds).map((item) => item.id);
  const clientMessages = Object.fromEntries(
    CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
  );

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
