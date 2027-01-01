import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { CandidateCardRoute } from '@/components/candidates/candidate-card-route';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { getQueryClient } from '@/server/query/query-client';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../../_lib/session';
import { prefetchApplicationBonus } from './_lib/application-bonus';
import { loadCandidateCard } from './_lib/card';

type Props = {
  params: Promise<{ candidateId: string }>;
  searchParams?: Promise<{ app?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ candidateId }, t] = await Promise.all([
    params,
    getTranslations('candidates.card'),
  ]);
  const result = await loadCandidateCard(candidateId).catch(() => null);
  return { title: result?.kind === 'ok' ? result.card.fullName : t('title') };
}

export default async function CandidateCardPage({
  params,
  searchParams,
}: Props) {
  const { candidateId } = await params;
  const [ctx, result] = await Promise.all([
    requireSession(),
    loadCandidateCard(candidateId),
  ]);
  if (result.kind !== 'ok') notFound();
  const id = result.card.id;
  const queryClient = getQueryClient();
  queryClient.setQueryData(candidateCardQuery(id).queryKey, result.card);
  if (result.history)
    queryClient.setQueryData(candidateHistoryQuery(id, 'all').queryKey, {
      pages: [result.history],
      pageParams: [null],
    });
  await prefetchApplicationBonus(
    ctx,
    queryClient,
    result.card,
    (await searchParams)?.app,
  );
  const owned = candidateCardQuery(id).queryKey;
  return (
    <HydrationBoundary
      state={dehydrate(queryClient, {
        shouldDehydrateQuery: (query) =>
          query.queryKey[0] === owned[0] &&
          query.queryKey[1] === owned[1] &&
          query.state.status === 'success',
      })}
    >
      <CandidateCardRoute candidateId={id} grants={effectiveGrants(ctx.auth)} />
    </HydrationBoundary>
  );
}
