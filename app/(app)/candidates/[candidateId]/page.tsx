import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { CandidateCardRoute } from '@/components/candidates/candidate-card-route';
import { Button } from '@/components/ui/button';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { getQueryClient } from '@/server/query/query-client';
import { getCandidateForEdit } from '@/server/services/candidate-form';
import { effectiveGrants } from '@/server/services/me';
import { requireSession } from '../../_lib/session';
import { loadCandidateCard } from './_lib/card';

type Props = { params: Promise<{ candidateId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ candidateId }, t] = await Promise.all([
    params,
    getTranslations('candidates.card'),
  ]);
  const result = await loadCandidateCard(candidateId).catch(() => null);
  return { title: result?.kind === 'ok' ? result.card.fullName : t('title') };
}

export default async function CandidateCardPage({ params }: Props) {
  const { candidateId } = await params;
  const [ctx, result] = await Promise.all([
    requireSession(),
    loadCandidateCard(candidateId),
  ]);
  if (result.kind !== 'ok') notFound();
  const id = result.card.id;
  const [editable, t] = await Promise.all([
    getCandidateForEdit(ctx, id),
    getTranslations('candidates.actions'),
  ]);
  const queryClient = getQueryClient();
  queryClient.setQueryData(candidateCardQuery(id).queryKey, result.card);
  if (result.history)
    queryClient.setQueryData(candidateHistoryQuery(id, 'all').queryKey, {
      pages: [result.history],
      pageParams: [null],
    });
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
      <CandidateCardRoute
        candidateId={id}
        grants={effectiveGrants(ctx.auth)}
        actions={
          editable && (
            <Button asChild variant="outline" className="h-11 md:h-10">
              <Link href={`/candidates/${id}/edit`}>{t('edit')}</Link>
            </Button>
          )
        }
      />
    </HydrationBoundary>
  );
}
