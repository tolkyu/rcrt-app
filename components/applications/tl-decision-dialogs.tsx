'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { rejectionReasonsQuery } from '@/lib/queries/rejection-reasons';
import { reasonLength } from '@/lib/reason-length';
import { takeRefused } from '@/lib/reason-refusals';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';
import { PipelineError } from './pipeline-error';
import { PipelineFormDialog } from './pipeline-form-dialog';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';
import { OnBehalfBanner } from './on-behalf-banner';
import { useUndoReject } from './use-undo-reject';

const DEFAULT_REASON = 'TL_DECLINED_PROFILE';

export function AcceptDialog({
  onBehalf,
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps & { onBehalf: boolean }) {
  const t = useTranslations('applications.pipeline');
  const { pending, failure, submit } = usePipelineAction({
    kind: 'accept',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: () => {
      onDone();
      toast.success(t(onBehalf ? 'onBehalf.accept.done' : 'accept.done'));
    },
  });
  return (
    <ConfirmDialog
      open
      title={t(onBehalf ? 'onBehalf.accept.title' : 'accept.title')}
      description={candidate.fullName}
      clampDescription
      consequence={[
        t('accept.consequenceStage'),
        t('accept.consequenceHistory'),
      ]}
      confirmLabel={t(onBehalf ? 'onBehalf.accept.confirm' : 'accept.confirm')}
      pending={pending}
      focusConfirm
      error={failure ? <PipelineError failure={failure} /> : null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => submit({ expectedVersion: application.version })}
    >
      {onBehalf && <OnBehalfBanner name={application.teamLeadName} />}
    </ConfirmDialog>
  );
}

export function DeclineDialog({
  onBehalf,
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps & { onBehalf: boolean }) {
  const t = useTranslations('applications.pipeline');
  const common = useTranslations('common');
  const reasonId = useId();
  const commentId = useId();
  const reasons = useQuery(rejectionReasonsQuery('TEAM_LEAD'));
  const undoReject = useUndoReject();
  const [chosen, setChosen] = useState('');
  const [comment, setComment] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const [charsRef, chars] = useReasonChars(comment.trim(), refused);
  const { pending, failure, submit } = usePipelineAction({
    kind: 'decline',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone,
    onRefused: (texts) => takeRefused(texts.comment, setRefused),
    onCommitted: (result) => {
      undoReject.offer(t(onBehalf ? 'onBehalf.decline.done' : 'decline.done'), {
        candidateId: candidate.id,
        applicationId: application.id,
        vacancyId: application.vacancy.id,
        version: result.version,
      });
    },
  });
  const items = reasons.data?.items ?? [];
  const reasonCode =
    chosen ||
    (items.some((item) => item.code === DEFAULT_REASON) ? DEFAULT_REASON : '');
  const reason = items.find((item) => item.code === reasonCode);
  const length = reasonLength(comment);
  const commentRequired = reason?.requiresComment === true;
  const blocker = !reason
    ? t('decline.needReason')
    : commentRequired && !hasVisibleChar(comment)
      ? t('decline.needComment')
      : length > APPLICATION_CLOSE_COMMENT_MAX
        ? t('decline.commentTooLong', { max: APPLICATION_CLOSE_COMMENT_MAX })
        : null;
  return (
    <PipelineFormDialog
      tone="destructive"
      title={t(onBehalf ? 'onBehalf.decline.title' : 'decline.title')}
      description={candidate.fullName}
      consequence={[t('decline.consequence'), t('decline.consequenceUndo')]}
      confirmLabel={t(
        onBehalf ? 'onBehalf.decline.confirm' : 'decline.confirm',
      )}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={!chars.invalid && blocker !== null}
      blockedReason={chars.invalid ? null : blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (chars.focusIfInvalid() || !reason) return;
        submit({
          expectedVersion: application.version,
          reasonCode: reason.code,
          ...(hasVisibleChar(comment) ? { comment: comment.trim() } : {}),
        });
      }}
    >
      {onBehalf && <OnBehalfBanner name={application.teamLeadName} />}
      {reasons.isError ? (
        <div role="alert" className="text-error-text space-y-2 text-sm">
          <p>{t('decline.reasonsFailed')}</p>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => void reasons.refetch()}
          >
            {common('retry')}
          </Button>
        </div>
      ) : (
        <FormField id={reasonId} label={t('decline.reason')} required>
          {(control) => (
            <Select
              {...control}
              value={reasonCode}
              onValueChange={setChosen}
              placeholder={t(
                reasons.data
                  ? 'decline.reasonPlaceholder'
                  : 'decline.reasonsLoading',
              )}
              disabled={!reasons.data || pending}
              options={items.map((item) => ({
                value: item.code,
                label: item.label,
              }))}
            />
          )}
        </FormField>
      )}
      <FormField
        id={commentId}
        label={t('decline.comment')}
        required={commentRequired}
        error={chars.error}
        counter={{
          count: length,
          max: APPLICATION_CLOSE_COMMENT_MAX,
          warnFrom: Math.ceil(APPLICATION_CLOSE_COMMENT_MAX * 0.9),
        }}
      >
        {(control) => (
          <Textarea
            {...control}
            ref={charsRef}
            value={comment}
            readOnly={pending}
            aria-readonly={pending || undefined}
            onChange={(event) => setComment(event.target.value)}
          />
        )}
      </FormField>
    </PipelineFormDialog>
  );
}
