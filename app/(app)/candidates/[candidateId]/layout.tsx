import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { candidateCardReturnPath } from '@/lib/candidate-card-location';
import { loadCandidateCard } from './_lib/card';

export default async function CandidateCardLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ candidateId: string }>;
}) {
  const { candidateId } = await params;
  const result = await loadCandidateCard(candidateId);
  if (result.kind === 'missing') notFound();
  if (result.kind === 'mfa') {
    const next = candidateCardReturnPath(`/candidates/${candidateId}`);
    redirect(
      next ? `/mfa/verify?next=${encodeURIComponent(next)}` : '/mfa/verify',
    );
  }
  return children;
}
