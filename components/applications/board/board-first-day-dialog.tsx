'use client';

import { useQuery } from '@tanstack/react-query';
import FirstDayDialog from '@/components/probation/first-day-dialog';
import { candidateProbationQuery } from '@/lib/queries/candidate-probation';
import type { ApplicationDetail } from '@/lib/schemas/candidate-card';
import type { ProbationView } from '@/lib/schemas/probation';

export default function BoardFirstDayDialog({
  detail,
  opened,
  name,
  capture,
  onClose,
  onDone,
  onCloseAutoFocus,
}: {
  detail: ApplicationDetail;
  opened: ProbationView;
  name: string;
  capture: () => { isCurrent: () => boolean };
  onClose: () => void;
  onDone: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const query = useQuery({
    ...candidateProbationQuery(detail.candidateId, detail.id),
    initialData: opened,
  });
  return (
    <FirstDayDialog
      opened={opened}
      live={query.data}
      candidateId={detail.candidateId}
      applicationId={detail.id}
      vacancyId={detail.vacancy.id}
      candidateName={name}
      access={{ enabled: () => true, capture }}
      refresh={async () => (await query.refetch()).data}
      onClose={onClose}
      onSaved={onDone}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  );
}
