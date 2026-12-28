'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { isMeetUrl } from '@/components/applications/meet-link-field';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { usePipelineAction } from '@/components/applications/use-pipeline-action';
import {
  INTERVIEW_DURATION_DEFAULT,
  interviewDurationOf,
} from '@/lib/interview-options';
import {
  kyivInputToIso,
  nextFullHourInput,
  toKyivInput,
} from '@/lib/kyiv-datetime';
import type { ApplicationDto } from '@/lib/schemas/application';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { useInterviewTimeSet } from './interview-time-set';
import { ScheduleFields } from './schedule-fields';

export default function ScheduleInterviewDialog({
  change = false,
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
  onMessage,
}: PipelineDialogProps & { change?: boolean }) {
  const t = useTranslations('applications.pipeline');
  const stages = useTranslations('candidates.stages');
  const timeSet = useInterviewTimeSet(onMessage);
  const client = useQueryClient();
  const timeId = useId();
  const durationId = useId();
  const meetId = useId();
  const timeRef = useRef<HTMLInputElement>(null);
  const [initial] = useState(() => {
    const current = change ? application.interview : undefined;
    const missed = current?.status.startsWith('NO_SHOW') ?? false;
    return {
      scheduled: !change
        ? nextFullHourInput(new Date())
        : current && !missed
          ? toKyivInput(new Date(current.scheduledAt))
          : '',
      duration: String(current?.durationMinutes ?? INTERVIEW_DURATION_DEFAULT),
      meetUrl: current?.meetUrl ?? '',
      request: Boolean(current?.reschedule),
    };
  });
  const [scheduled, setScheduled] = useState(initial.scheduled);
  const [duration, setDuration] = useState(initial.duration);
  const [meetUrl, setMeetUrl] = useState(initial.meetUrl);
  const [now, setNow] = useState(() => Date.now());
  const [sent, setSent] = useState<string | null>(null);
  const [linkLeft, setLinkLeft] = useState(false);
  const iso = kyivInputToIso(scheduled);
  const minutes = interviewDurationOf(duration);
  const timeChanged = !change || scheduled !== initial.scheduled;
  const durationChanged = !change || duration !== initial.duration;
  const linkChanged = !change || meetUrl.trim() !== initial.meetUrl;
  const title = change ? t('interview.changeTime') : t('schedule.title');
  const showPlanned = (result: ApplicationDto, at: string) => {
    client.setQueryData<CandidateCard>(
      queryKeys.candidate(candidate.id),
      (card) =>
        card && {
          ...card,
          applications: card.applications.map((item) =>
            item.id === application.id
              ? {
                  ...item,
                  stage: result.stage,
                  version: result.version,
                  subState: null,
                  interviewAt: at,
                  actions: [],
                  blocked: [],
                }
              : item,
          ),
        },
    );
  };
  const { pending, failure, submit } = usePipelineAction({
    kind: change ? 'changeTime' : 'schedule',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: (result) => {
      onDone();
      if (iso === null || minutes === null) return;
      if (!change) showPlanned(result, iso);
      timeSet({
        scheduledAt: iso,
        version: result.version,
        scheduled: !change,
        change: !change
          ? 'invite'
          : timeChanged || durationChanged
            ? 'moved'
            : 'link',
      });
    },
  });
  const past =
    (timeChanged && iso !== null && Date.parse(iso) <= now) ||
    (failure === 'timeInPast' && sent === scheduled);
  const timeError = past
    ? t('error.timeInPast')
    : iso === null && scheduled !== ''
      ? t('error.timeSkipped')
      : undefined;
  const meetValid = isMeetUrl(meetUrl);
  const linkShown = linkLeft && meetUrl.trim() !== '';
  const unchanged = !timeChanged && !durationChanged && !linkChanged;
  const blocker =
    scheduled === ''
      ? t('slots.needTime')
      : !meetValid && !linkShown
        ? t('meet.invalid')
        : unchanged
          ? t('interview.unchangedTime')
          : null;
  const blockedBy = timeError
    ? `${timeId}-error`
    : minutes === null
      ? `${durationId}-error`
      : !meetValid && linkShown
        ? `${meetId}-error`
        : undefined;
  return (
    <PipelineFormDialog
      title={title}
      description={candidate.fullName}
      consequence={
        !change
          ? [t('schedule.consequenceStage', { stage: stages('TL_INTERVIEW') })]
          : initial.request && timeChanged
            ? [t('interview.closesRequest')]
            : []
      }
      confirmLabel={title}
      initialFocus={timeRef}
      pending={pending}
      error={
        failure && failure !== 'timeInPast' ? (
          <PipelineError failure={failure} />
        ) : null
      }
      confirmBlocked={blocker !== null || blockedBy !== undefined}
      blockedReason={blockedBy ? null : blocker}
      blockedBy={blockedBy}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (iso === null || minutes === null) return;
        const at = Date.now();
        setNow(at);
        if (timeChanged && Date.parse(iso) <= at) return;
        setSent(scheduled);
        submit({
          expectedVersion: application.version,
          ...(timeChanged ? { scheduledAt: iso } : {}),
          ...(durationChanged ? { durationMinutes: minutes } : {}),
          ...(linkChanged ? { meetUrl: meetUrl.trim() } : {}),
        });
      }}
    >
      <ScheduleFields
        teamLeadName={change ? null : application.teamLeadName}
        time={{
          id: timeId,
          ref: timeRef,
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
    </PipelineFormDialog>
  );
}
