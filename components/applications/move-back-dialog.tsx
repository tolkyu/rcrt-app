'use client';

import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { reasonLength } from '@/lib/reason-length';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { toast } from '@/lib/toast';
import { PipelineError } from './pipeline-error';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';

export default function MoveBackDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline.moveBack');
  const { pending, failure, submit } = usePipelineAction({
    kind: 'moveBack',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: () => {
      onDone();
      toast.success(t('done'));
    },
  });
  return (
    <ConfirmDialog
      open
      title={t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={[t('consequenceStage'), t('consequenceDecision')]}
      confirmLabel={t('confirm')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} moveBack /> : null}
      reason={{
        label: t('comment'),
        maxLength: APPLICATION_CLOSE_COMMENT_MAX,
        countLength: reasonLength,
      }}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={(comment) =>
        submit({ expectedVersion: application.version, comment })
      }
    />
  );
}
