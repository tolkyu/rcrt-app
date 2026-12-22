'use client';

import { useTranslations, useFormatter } from 'next-intl';
import { useId, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { kyivDayAfter, UNDO_DAYS } from '@/lib/application-pipeline';
import { DATE_ONLY } from '@/lib/format';
import { reasonLength } from '@/lib/reason-length';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';
import { PipelineError } from './pipeline-error';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';

export default function UndoDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline');
  const tStage = useTranslations('candidates.stages');
  const format = useFormatter();
  const commentId = useId();
  const [comment, setComment] = useState('');
  const { pending, failure, submit } = usePipelineAction({
    kind: 'undo',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: (result) => {
      onDone();
      toast.success(t('undo.done'), {
        description: t('undo.doneDescription', {
          stage: tStage(result.stage),
        }),
      });
    },
  });
  const to = application.actions.find(
    (item) => item.action === 'UNDO_REJECT',
  )?.to;
  const until = application.closedAt
    ? format.dateTime(
        new Date(`${kyivDayAfter(application.closedAt, UNDO_DAYS)}T12:00:00Z`),
        DATE_ONLY,
      )
    : null;
  const length = reasonLength(comment);
  const tooLong = length > APPLICATION_CLOSE_COMMENT_MAX;
  return (
    <ConfirmDialog
      open
      title={t('undo.title')}
      description={candidate.fullName}
      clampDescription
      consequence={[
        ...(to ? [t('undo.consequenceStage', { stage: tStage(to) })] : []),
        ...(until ? [t('undo.consequenceUntil', { date: until })] : []),
      ]}
      confirmLabel={t('undo.confirm')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} undo /> : null}
      confirmBlocked={tooLong}
      blockedReason={
        tooLong
          ? t('decline.commentTooLong', { max: APPLICATION_CLOSE_COMMENT_MAX })
          : null
      }
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() =>
        submit({
          expectedVersion: application.version,
          ...(hasVisibleChar(comment) ? { comment: comment.trim() } : {}),
        })
      }
    >
      <FormField
        id={commentId}
        label={t('undo.comment')}
        counter={{
          count: length,
          max: APPLICATION_CLOSE_COMMENT_MAX,
          warnFrom: Math.ceil(APPLICATION_CLOSE_COMMENT_MAX * 0.9),
        }}
      >
        {(control) => (
          <Textarea
            {...control}
            value={comment}
            readOnly={pending}
            aria-readonly={pending || undefined}
            onChange={(event) => setComment(event.target.value)}
          />
        )}
      </FormField>
    </ConfirmDialog>
  );
}
