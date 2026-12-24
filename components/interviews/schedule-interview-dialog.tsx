'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import {
  isMeetUrl,
  MeetLinkField,
} from '@/components/applications/meet-link-field';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { usePipelineAction } from '@/components/applications/use-pipeline-action';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import {
  INTERVIEW_DURATION_DEFAULT,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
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

const durationOf = (value: string) => {
  const minutes = Number(value);
  return /^\d+$/.test(value) &&
    minutes >= INTERVIEW_DURATION_MIN &&
    minutes <= INTERVIEW_DURATION_MAX
    ? minutes
    : null;
};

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
  const minutes = durationOf(duration);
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
      {!change && application.teamLeadName && (
        <p className="text-sm">
          <span className="text-muted-foreground-strong">
            {t('schedule.teamLead')}
          </span>{' '}
          <span className="font-medium">{application.teamLeadName}</span>
        </p>
      )}
      <FormField
        id={timeId}
        label={t('schedule.scheduledAt')}
        required
        hint={t('start.scheduledHint')}
        error={timeError}
      >
        {(control) => (
          <Input
            {...control}
            ref={timeRef}
            type="datetime-local"
            value={scheduled}
            readOnly={pending}
            aria-readonly={pending || undefined}
            className="text-base md:text-sm"
            onChange={(event) => {
              setNow(Date.now());
              setScheduled(event.target.value);
            }}
          />
        )}
      </FormField>
      <FormField
        id={durationId}
        label={t('schedule.duration')}
        required
        error={minutes === null ? t('schedule.durationInvalid') : undefined}
      >
        {(control) => (
          <Input
            {...control}
            inputMode="numeric"
            autoComplete="off"
            value={duration}
            readOnly={pending}
            aria-readonly={pending || undefined}
            className="text-base md:text-sm"
            onChange={(event) => setDuration(event.target.value)}
          />
        )}
      </FormField>
      <div onBlur={() => setLinkLeft(true)}>
        <MeetLinkField
          id={meetId}
          label={t('start.meetUrl')}
          required
          value={meetUrl}
          readOnly={pending}
          onChange={setMeetUrl}
        />
      </div>
    </PipelineFormDialog>
  );
}
