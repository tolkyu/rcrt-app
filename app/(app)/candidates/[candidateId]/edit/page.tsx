import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { CandidateEditForm } from '@/components/candidates/form/candidate-edit-form';
import { getCandidateForEdit } from '@/server/services/candidate-form';
import { requireSession } from '../../../_lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('candidates.edit');
  return { title: t('title') };
}

export default async function EditCandidatePage({
  params,
}: {
  params: Promise<{ candidateId: string }>;
}) {
  const [ctx, { candidateId }] = await Promise.all([requireSession(), params]);
  const stored = await getCandidateForEdit(ctx, candidateId);
  if (!stored) notFound();
  return (
    <CandidateEditForm
      key={stored.id}
      stored={stored}
      actorId={ctx.auth.userId}
    />
  );
}
