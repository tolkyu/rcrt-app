'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { ScheduleFields } from '@/components/interviews/schedule-fields';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';
import type { ForceTarget } from '@/lib/force-move';
import {
  INTERVIEW_DURATION_DEFAULT,
  interviewDurationOf,
} from '@/lib/interview-options';
import { kyivInputToIso, nextFullHourInput } from '@/lib/kyiv-datetime';
import { isUnfinishedPolygraph } from '@/lib/polygraph-options';
import { takeRefused } from '@/lib/reason-refusals';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';
import { isMeetUrl } from './meet-link-field';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { PipelineError } from './pipeline-error';
import { PipelineFormDialog } from './pipeline-form-dialog';
import { usePipelineAction } from './use-pipeline-action';

export default function ForceMoveDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
  onCommitted,
  onWriteFailed,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline');
  const stages = useTranslations('candidates.stages');
  const tPolygraph = useTranslations('applications.polygraph');
  const stageId = useId();
  const commentId = useId();
  const timeId = useId();
  const durationId = useId();
  const meetId = useId();
  const [chosen, setTarget] = useState<ForceTarget | null>(null);
  const [comment, setComment] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState(() =>
    nextFullHourInput(new Date()),
  );
  const [duration, setDuration] = useState(String(INTERVIEW_DURATION_DEFAULT));
  const [meetUrl, setMeetUrl] = useState('');
  const [linkLeft, setLinkLeft] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [sent, setSent] = useState<string | null>(null);
  const [charsRef, chars] = useReasonChars(comment.trim(), refused);
  const { pending, failure, submit } = usePipelineAction({
    kind: 'forceMove',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onWriteFailed,
    onCommitted: () => void onCommitted?.(),
    onRefused: (texts) => takeRefused(texts.comment, setRefused),
    onDone: (result) => {
      onDone();
      toast.success(t('forceMove.done', { stage: stages(result.stage) }));
    },
  });

  const { stage, forceTargets = [] } = application;
  const target = chosen && forceTargets.includes(chosen) ? chosen : null;
  const interview = target === 'TL_INTERVIEW';
  const openInterview =
    stage === 'TL_INTERVIEW' &&
    (application.interview?.status === 'SCHEDULED' ||
      application.interview?.status === 'RESCHEDULE_PENDING');
  const iso = kyivInputToIso(scheduled);
  const minutes = interviewDurationOf(duration);
  const length = serverTextLength(comment);
  const past =
    (iso !== null && Date.parse(iso) <= now) ||
    (failure === 'timeInPast' && sent === scheduled);
  const timeError = past
    ? t('error.timeInPast')
    : iso === null && scheduled !== ''
      ? t('error.timeSkipped')
      : undefined;
  const meetValid = isMeetUrl(meetUrl);
  const linkShown = linkLeft && meetUrl.trim() !== '';
  const interviewBlocker = !interview
    ? null
    : scheduled === ''
      ? t('slots.needTime')
      : !meetValid && !linkShown
        ? t('meet.invalid')
        : null;
  const blocker = !target
    ? t('forceMove.needStage')
    : (interviewBlocker ??
      (!hasVisibleChar(comment)
        ? t('decline.needComment')
        : length > APPLICATION_CLOSE_COMMENT_MAX
          ? t('decline.commentTooLong', { max: APPLICATION_CLOSE_COMMENT_MAX })
          : null));
  const blockedBy = !interview
    ? undefined
    : timeError
      ? `${timeId}-error`
      : minutes === null
        ? `${durationId}-error`
        : !meetValid && linkShown
          ? `${meetId}-error`
          : undefined;

  const consequences = (to: ForceTarget) => {
    const order: readonly string[] = ACTIVE_APPLICATION_STAGES;
    const skipped = ACTIVE_APPLICATION_STAGES.slice(
      order.indexOf(stage) + 1,
      order.indexOf(to),
    );
    const accepts =
      to !== 'SUBMITTED_TO_TL' &&
      (stage === 'NEW' ||
        stage === 'IN_WORK' ||
        application.subState === 'TL_PENDING');
    return [
      t('schedule.consequenceStage', { stage: stages(to) }),
      ...(skipped.length
        ? [
            t('forceMove.consequenceSkipped', {
              stages: skipped.map((item) => stages(item)).join(', '),
            }),
          ]
        : []),
      t('forceMove.consequenceMark'),
      ...(accepts ? [t('forceMove.consequenceAccept')] : []),
      ...(stage === 'IN_WORK' && application.screeningAt
        ? [t('forceMove.consequenceScreening')]
        : []),
      ...(openInterview ? [t('moveBack.consequenceInterview')] : []),
      ...(to === 'POLYGRAPH' ? [t('forceMove.consequenceAttempt')] : []),
      ...(isUnfinishedPolygraph(application.polygraph)
        ? [tPolygraph('cancelConsequence')]
        : []),
    ];
  };

  return (
    <PipelineFormDialog
      title={t('forceMove.title')}
      description={candidate.fullName}
      consequence={target ? consequences(target) : []}
      confirmLabel={t('forceMove.confirm')}
      initialFocus={{
        get current() {
          return document.getElementById(stageId);
        },
      }}
      pending={pending}
      error={
        failure && !(interview && failure === 'timeInPast') ? (
          <PipelineError failure={failure} />
        ) : null
      }
      confirmBlocked={
        !chars.invalid && (blocker !== null || blockedBy !== undefined)
      }
      blockedReason={blockedBy || chars.invalid ? null : blocker}
      blockedBy={blockedBy}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (chars.focusIfInvalid() || !target) return;
        const common = {
          expectedVersion: application.version,
          comment: comment.trim(),
        };
        if (target !== 'TL_INTERVIEW') {
          submit({ ...common, targetStage: target });
          return;
        }
        if (iso === null || minutes === null) return;
        const at = Date.now();
        setNow(at);
        if (Date.parse(iso) <= at) return;
        setSent(scheduled);
        submit({
          ...common,
          targetStage: target,
          scheduledAt: iso,
          meetUrl: meetUrl.trim(),
          durationMinutes: minutes,
        });
      }}
    >
      <FormField id={stageId} label={t('forceMove.stage')} required>
        {(control) => (
          <Select
            {...control}
            value={target ?? ''}
            onValueChange={(value) =>
              setTarget(forceTargets.find((item) => item === value) ?? null)
            }
            placeholder={t('forceMove.needStage')}
            disabled={pending}
            options={forceTargets.map((value) => ({
              value,
              label: stages(value),
            }))}
          />
        )}
      </FormField>
      {interview && (
        <ScheduleFields
          teamLeadName={application.teamLeadName}
          time={{
            id: timeId,
            value: scheduled,
            error: timeError,
            onChange: (value) => {
              setNow(Date.now());
              setScheduled(value);
            },
          }}
          duration={{
            id: durationId,
            value: duration,
            invalid: minutes === null,
            onChange: setDuration,
          }}
          meet={{
            id: meetId,
            value: meetUrl,
            onBlur: () => setLinkLeft(true),
            onChange: setMeetUrl,
          }}
          readOnly={pending}
        />
      )}
      <FormField
        id={commentId}
        label={t('forceMove.comment')}
        required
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
