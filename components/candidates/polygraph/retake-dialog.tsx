'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { POLYGRAPH_RETAKE_COMMENT_MAX } from '@/lib/polygraph-options';
import { HrPicker } from './hr-picker';
import {
  PolygraphCommentField,
  useCommentBlocker,
} from './polygraph-comment-field';
import type { PolygraphDialogProps } from './polygraph-dialog-props';
import { useHrPicker } from './use-hr-picker';
import { usePolygraphWrite } from './use-polygraph-write';

export default function RetakeDialog({
  hrUserId,
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  access,
  onPending,
  onClose,
  onDone,
  onStale,
  onCloseAutoFocus,
}: PolygraphDialogProps & { hrUserId: string | null }) {
  const t = useTranslations('applications.polygraph');
  const pipelineError = useTranslations('applications.pipeline.error');
  const id = useId();
  const [expectedVersion] = useState(version);
  const [comment, setComment] = useState('');
  const picker = useHrPicker(candidateId, applicationId, access, hrUserId);
  const mutation = usePolygraphWrite<'onHold' | 'notOpen' | 'notEligible'>(
    'retake',
    {
      candidateId,
      applicationId,
      vacancyId,
      access,
      onDone,
      onStale,
      onPending,
      fieldFailures: { not_eligible: 'notEligible' },
      codeFailures: {
        VACANCY_ON_HOLD: 'onHold',
        VACANCY_NOT_OPEN: 'notOpen',
      },
    },
  );
  const commentBlocker = useCommentBlocker(
    comment,
    POLYGRAPH_RETAKE_COMMENT_MAX,
    true,
  );
  const failure =
    mutation.failure === 'onHold' || mutation.failure === 'notOpen'
      ? pipelineError(mutation.failure)
      : mutation.failure && t(mutation.failure);
  return (
    <PipelineFormDialog
      title={t('retake')}
      description={candidateName}
      consequence={[t('retakeNotice')]}
      confirmLabel={t('retake')}
      pending={mutation.pending}
      initialFocus={picker.first}
      error={failure}
      confirmBlocked={
        !picker.selected ||
        commentBlocker !== null ||
        picker.people.isFetching ||
        !access.enabled()
      }
      blockedReason={picker.selected ? commentBlocker : null}
      blockedBy={id}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (picker.selected)
          void mutation.submit({
            expectedVersion,
            hrUserId: picker.selected.id,
            comment,
          });
      }}
    >
      <HrPicker picker={picker} id={id} disabled={mutation.pending} />
      <PolygraphCommentField
        value={comment}
        onChange={setComment}
        max={POLYGRAPH_RETAKE_COMMENT_MAX}
        required
        pending={mutation.pending}
      />
    </PipelineFormDialog>
  );
}
