'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { candidateListHref } from '@/lib/candidate-card-link';
import type { ReactNode } from 'react';
import type { Me } from '@/lib/schemas/me';
import { CandidateCardFrame } from './candidate-card-frame';
import { CandidateCardView } from './candidate-card-view';

export function CandidateCardRoute({
  candidateId,
  grants,
  actions,
}: {
  candidateId: string;
  grants: Me['grants'];
  actions?: ReactNode;
}) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <CandidateCardFrame href={candidateListHref(params)}>
      <CandidateCardView
        candidateId={candidateId}
        grants={grants}
        actions={actions}
        requestedApplication={params.getAll('app')}
        refresh={() => router.refresh()}
      />
    </CandidateCardFrame>
  );
}
