'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import type { PolygraphAccess } from './candidate-polygraph';
import { HrPicker } from './hr-picker';
import { useHrPicker } from './use-hr-picker';
import { useTakePolygraph } from './use-take-polygraph';

export default function AssignHrDialog({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  hrUserId,
  access,
  refreshing,
  onClose,
  onDone,
  onStale,
  onCloseAutoFocus,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  version: number;
  hrUserId: string | null;
  access: PolygraphAccess;
  refreshing: boolean;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications.polygraph');
  const id = useId();
  const [expectedVersion] = useState(version);
  const picker = useHrPicker(candidateId, applicationId, access, hrUserId);
  const { people, selected, chosen, first } = picker;
  const mutation = useTakePolygraph(
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
  );
  return (
    <PipelineFormDialog
      title={t('assign')}
      description={candidateName}
      consequence={[]}
      confirmLabel={t('assign')}
      pending={mutation.pending}
      error={mutation.failure ? t(mutation.failure) : null}
      confirmBlocked={
        !selected ||
        chosen === hrUserId ||
        people.isFetching ||
        refreshing ||
        !access.enabled()
      }
      blockedReason={null}
      blockedBy={id}
      initialFocus={first}
      onConfirm={() => {
        if (selected && !people.isFetching && !refreshing)
          void mutation.submit(expectedVersion, selected.id);
      }}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <HrPicker picker={picker} id={id} disabled={mutation.pending} />
    </PipelineFormDialog>
  );
}
