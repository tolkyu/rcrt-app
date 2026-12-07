'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import type { Me } from '@/lib/schemas/me';
import { CandidateCardView } from './candidate-card-view';

export function CandidateCardRoute({
  candidateId,
  grants,
}: {
  candidateId: string;
  grants: Me['grants'];
}) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <CandidateCardView
      candidateId={candidateId}
      grants={grants}
      requestedApplication={params.getAll('app')}
      refresh={() => router.refresh()}
    />
  );
}
