'use client';

import { useTranslations } from 'next-intl';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toast } from '@/lib/toast';
import { useInterviewAction } from './interview-action';

export function NoShowDialog({
  kind,
  ...props
}: PipelineDialogProps & { kind: 'noShowCandidate' | 'noShowTl' }) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const label = t(`interview.${kind}`);
  const { pending, failure, submit } = useInterviewAction(kind, props, () => {
    onDone();
    toast.success(label);
  });
  return (
    <ConfirmDialog
      open
      title={`${label}?`}
      description={candidate.fullName}
      clampDescription
      consequence={[t('interview.noShowConsequence')]}
      confirmLabel={label}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() =>
        submit({
          expectedVersion: application.version,
          who: kind === 'noShowTl' ? 'TL' : 'CANDIDATE',
        })
      }
    />
  );
}
