import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuditView } from '@/components/settings/audit-view';
import {
  auditApiFilters,
  auditSearchParams,
  parseAuditSearch,
} from '@/lib/audit-filters';
import { AUDIT_SYSTEM_ACTOR } from '@/lib/audit-constants';
import { auditQuery } from '@/lib/queries/settings';
import { getQueryClient } from '@/server/query/query-client';
import { getAuditActor, listAudit } from '@/server/services/audit';
import { requireSettingsSection } from '../../_lib/settings-section';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings.audit');
  return { title: t('metaTitle') };
}

export default async function SettingsAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [ctx, params] = await Promise.all([
    requireSettingsSection('audit'),
    searchParams,
  ]);
  const search = parseAuditSearch(params);
  const filters = auditApiFilters(search, ctx.clock.now());
  const queryClient = getQueryClient();
  const { queryKey, initialPageParam } = auditQuery(filters);
  const [, initialActor] = await Promise.all([
    queryClient.prefetchInfiniteQuery({
      queryKey,
      initialPageParam,
      queryFn: () => listAudit(ctx, filters),
    }),
    search.actorId && search.actorId !== AUDIT_SYSTEM_ACTOR
      ? getAuditActor(ctx, search.actorId)
      : null,
  ]);
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'settings' && query.state.status === 'success',
      })}
    >
      <AuditView
        key={auditSearchParams(search).toString()}
        initialSearch={search}
        initialFilters={filters}
        initialActor={initialActor}
      />
    </HydrationBoundary>
  );
}
