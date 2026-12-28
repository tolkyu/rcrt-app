'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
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
      {...dialog.frame}
      title={t('actions.noShow')}
      consequence={[t('noShowConsequence')]}
      confirmLabel={t('actions.noShow')}
      tone="destructive"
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
        readOnly={dialog.frame.pending}
      />
    </PipelineFormDialog>
  );
}
