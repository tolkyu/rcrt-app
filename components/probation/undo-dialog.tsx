'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  OfferCommentField,
  useOfferComment,
} from '@/components/offer/offer-comment-field';
import { ApiError } from '@/lib/api-client';
import {
  useProbationDialog,
  type ProbationDialogProps,
} from './use-probation-dialog';

export default function UndoDialog(props: ProbationDialogProps) {
  const t = useTranslations('applications.probation');
  const id = useId();
  const comment = useOfferComment();
  const dialog = useProbationDialog(props, 'undo', (error) => {
    if (
      !(error instanceof ApiError) ||
      !error.fieldErrors.some(({ path }) => path === 'body.comment')
    )
      return false;
    comment.require();
    return true;
  });
  return (
    <PipelineFormDialog
      {...dialog.frame}
      title={t('actions.undo')}
      confirmLabel={t('actions.undo')}
      initialFocus={comment.ref}
      onConfirm={() => {
        if (comment.focusIfInvalid()) return;
        const text = comment.value.trim();
        if (!text) return comment.require();
        dialog.submit('probation/undo', { comment: text });
      }}
    >
      <OfferCommentField
        id={`${id}-comment`}
        comment={comment}
        required
        readOnly={dialog.frame.pending}
      />
    </PipelineFormDialog>
  );
}
