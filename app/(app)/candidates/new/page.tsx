import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { CandidateCreateForm } from '@/components/candidates/form/candidate-create-form';
import { getCandidateFormOptions } from './_lib/options';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('candidates.create');
  return { title: t('title') };
}

export default async function NewCandidatePage() {
  const { verticals, sourcers, verticalId, actorId } =
    await getCandidateFormOptions();
  if (verticals.length === 0) notFound();
  return (
    <CandidateCreateForm
      verticals={verticals}
      sourcers={sourcers}
      initialVerticalId={verticalId}
      actorId={actorId}
    />
  );
}
