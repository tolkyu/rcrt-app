'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  OfferCommentField,
  useOfferComment,
} from '@/components/offer/offer-comment-field';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

export default function NoShowDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const id = useId();
  const comment = useOfferComment();
  const dialog = useProbationDialog(props, 'noShow');
  return (
    <PipelineFormDialog
      title={t('actions.noShow')}
      description={props.candidateName}
      consequence={[t('noShowConsequence')]}
      confirmLabel={t('actions.noShow')}
      tone="destructive"
      pending={dialog.pending}
      error={dialog.failure && <PipelineError failure={dialog.failure} />}
      confirmBlocked={dialog.blocked}
      blockedReason={null}
      onClose={props.onClose}
      onCloseAutoFocus={props.onCloseAutoFocus}
      onConfirm={() => {
        if (comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        dialog.submit('first-day/no-show', text ? { comment: text } : {});
      }}
    >
      <OfferCommentField
        id={`${id}-comment`}
        comment={comment}
        required={false}
        readOnly={dialog.pending}
      />
    </PipelineFormDialog>
  );
}
