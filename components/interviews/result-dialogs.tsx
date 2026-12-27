'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { OnBehalfBanner } from '@/components/applications/on-behalf-banner';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { useUndoReject } from '@/components/applications/use-undo-reject';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import type { ApplicationActionCode } from '@/lib/application-actions';
import { rejectionReasonsQuery } from '@/lib/queries/rejection-reasons';
import { takeRefused } from '@/lib/reason-refusals';
import {
  interviewPassSchema,
  TL_INTERVIEW_REASON_CODES,
} from '@/lib/schemas/interview';
import { toast } from '@/lib/toast';
import { useDraft, useInterviewAction } from './interview-action';
import { InterviewTextField } from './text-field';

const FEEDBACK_MAX = 2000;
const feedbackRule = interviewPassSchema.shape.feedback;

const onBehalfOf = (
  application: PipelineDialogProps['application'],
  action: ApplicationActionCode,
) =>
  application.actions.some((item) => item.action === action && item.onBehalf);

function useFeedback(applicationId: string, kind: 'pass' | 'notPass') {
  const t = useTranslations('applications.pipeline');
  const id = useId();
  const draft = useDraft(applicationId, kind);
  const [refused, setRefused] = useState<string | null>(null);
  const [charsRef, chars] = useReasonChars(draft.text, refused);
  const valid = !chars.invalid && feedbackRule.safeParse(draft.text).success;
  const tooLong = draft.text.trim().length > FEEDBACK_MAX;
  const error = valid
    ? null
    : tooLong
      ? t('submit.tooLong', { max: FEEDBACK_MAX })
      : t('interview.feedbackInvalid');
  const [left, setLeft] = useState(false);
  const shown = !valid && (tooLong || left);
  const field = (readOnly: boolean) => (
    <div onBlur={() => setLeft(true)}>
      <InterviewTextField
        id={id}
        label={t('interview.feedback')}
        hint={t('submit.visibility')}
        value={draft.text}
        max={FEEDBACK_MAX}
        error={error}
        readOnly={readOnly}
        charsError={chars.error}
        inputRef={charsRef}
        onChange={draft.setText}
      />
    </div>
  );
  return {
    value: draft.text,
    clear: draft.clear,
    field,
    valid,
    invalid: chars.invalid,
    focusIfInvalid: chars.focusIfInvalid,
    takeRefusal: (texts: Partial<Record<string, string>>) =>
      takeRefused(texts.feedback, setRefused),
    blockedReason: valid || shown || chars.invalid ? null : error,
    blockedBy: shown ? `${id}-error` : undefined,
  };
}

export function PassDialog(props: PipelineDialogProps) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const stages = useTranslations('candidates.stages');
  const feedback = useFeedback(application.id, 'pass');
  const { pending, failure, submit } = useInterviewAction(
    'pass',
    props,
    () => {
      onDone();
      toast.success(t('interview.passed'));
    },
    feedback.clear,
    feedback.takeRefusal,
  );
  return (
    <PipelineFormDialog
      title={t('interview.pass')}
      description={candidate.fullName}
      consequence={[
        t('schedule.consequenceStage', { stage: stages('POLYGRAPH') }),
      ]}
      confirmLabel={t('interview.pass')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={!feedback.invalid && !feedback.valid}
      blockedReason={feedback.blockedReason}
      blockedBy={feedback.blockedBy}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (feedback.focusIfInvalid()) return;
        submit({
          expectedVersion: application.version,
          feedback: feedback.value,
        });
      }}
    >
      {onBehalfOf(application, 'TL_INTERVIEW_PASS') && (
        <OnBehalfBanner name={application.teamLeadName} />
      )}
      {feedback.field(pending)}
    </PipelineFormDialog>
  );
}

export function NotPassDialog(props: PipelineDialogProps) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const common = useTranslations('common');
  const reasonId = useId();
  const reasons = useQuery(rejectionReasonsQuery('TL_INTERVIEW'));
  const undoReject = useUndoReject();
  const feedback = useFeedback(application.id, 'notPass');
  const [chosen, setChosen] = useState<string>('TL_INTERVIEW_FAILED');
  const reasonCode = TL_INTERVIEW_REASON_CODES.find((code) => code === chosen);
  const items = reasons.data?.items ?? [];
  const reason = items.find((item) => item.code === reasonCode);
  const { pending, failure, submit } = useInterviewAction(
    'notPass',
    props,
    onDone,
    (result) => {
      feedback.clear();
      undoReject.offer(t('interview.failed'), {
        candidateId: candidate.id,
        applicationId: application.id,
        vacancyId: application.vacancy.id,
        version: result.version,
      });
    },
    feedback.takeRefusal,
  );
  return (
    <PipelineFormDialog
      tone="destructive"
      title={t('interview.notPass')}
      description={candidate.fullName}
      consequence={[t('decline.consequence'), t('decline.consequenceUndo')]}
      confirmLabel={t('interview.notPass')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={!feedback.invalid && (!reason || !feedback.valid)}
      blockedReason={
        feedback.invalid
          ? null
          : reason
            ? feedback.blockedReason
            : t('decline.needReason')
      }
      blockedBy={reason ? feedback.blockedBy : undefined}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (feedback.focusIfInvalid() || !reason || !reasonCode) return;
        submit({
          expectedVersion: application.version,
          reasonCode,
          feedback: feedback.value,
        });
      }}
    >
      {onBehalfOf(application, 'TL_INTERVIEW_REJECT') && (
        <OnBehalfBanner name={application.teamLeadName} />
      )}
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
        <div>
          <FormField id={reasonId} label={t('decline.reason')} required>
            {(control) => (
              <Select
                {...control}
                value={reason ? chosen : ''}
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
        </div>
      )}
      {feedback.field(pending)}
    </PipelineFormDialog>
  );
}
