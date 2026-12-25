'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { candidateListHref } from '@/lib/candidate-card-link';
import type { Me } from '@/lib/schemas/me';
import { CandidateCardFrame } from './candidate-card-frame';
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
    <CandidateCardFrame href={candidateListHref(params)}>
      <CandidateCardView
        candidateId={candidateId}
        grants={grants}
        requestedApplication={params.getAll('app')}
        openComments={params.getAll('tab').join() === 'comments'}
        onDeleted={() => {
          router.replace(candidateListHref(params));
          router.refresh();
        }}
        onMerged={(survivorId) => {
          router.replace(`/candidates/${survivorId}`);
          router.refresh();
        }}
        refresh={() => router.refresh()}
      />
    </CandidateCardFrame>
  );
}
