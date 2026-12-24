import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { InvitationsView } from '@/components/invitations/invitations-view';
import { queryKeys } from '@/lib/query-keys';
import { inviterPairsOf } from '@/server/authz/invite-scope';
import { getQueryClient } from '@/server/query/query-client';
import { listOwnInvitePage } from '@/server/services/auth/invite-delegated';
import { requireSession } from '../_lib/session';
import { getVisibleVerticals } from '../_lib/verticals';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('invitations');
  return { title: t('metaTitle') };
}

export default async function InvitationsPage() {
  const [ctx, verticals] = await Promise.all([
    requireSession(),
    getVisibleVerticals(),
  ]);
  const names = new Map(verticals.items.map((v) => [v.id, v.name]));
  const pairs = inviterPairsOf(ctx.auth).flatMap((pair) => {
    const verticalName = names.get(pair.verticalId);
    return verticalName ? [{ ...pair, verticalName }] : [];
  });
  const queryClient = getQueryClient();
  await queryClient.prefetchInfiniteQuery({
    queryKey: queryKeys.ownInvites(),
    initialPageParam: null as string | null,
    queryFn: () => listOwnInvitePage(ctx, {}),
  });
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === 'invitations' &&
          query.state.status === 'success',
      })}
    >
      <InvitationsView pairs={pairs} />
    </HydrationBoundary>
  );
}
