'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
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
import { kyivInputToIso, nextFullHourInput } from '@/lib/kyiv-datetime';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { toast } from '@/lib/toast';

const WHEN = {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

const durationOf = (value: string) => {
  const minutes = Number(value);
  return /^\d+$/.test(value) &&
    minutes >= INTERVIEW_DURATION_MIN &&
    minutes <= INTERVIEW_DURATION_MAX
    ? minutes
    : null;
};

export default function ScheduleInterviewDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline');
  const stages = useTranslations('candidates.stages');
  const format = useFormatter();
  const client = useQueryClient();
  const timeId = useId();
  const durationId = useId();
  const meetId = useId();
  const timeRef = useRef<HTMLInputElement>(null);
  const [scheduled, setScheduled] = useState(() =>
    nextFullHourInput(new Date()),
  );
  const [duration, setDuration] = useState(String(INTERVIEW_DURATION_DEFAULT));
  const [meetUrl, setMeetUrl] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [sent, setSent] = useState<string | null>(null);
  const [linkLeft, setLinkLeft] = useState(false);
  const iso = kyivInputToIso(scheduled);
  const minutes = durationOf(duration);
  const { pending, failure, submit } = usePipelineAction({
    kind: 'schedule',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: (result) => {
      onDone();
      if (iso === null) return;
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
                    interviewAt: iso,
                    actions: [],
                    blocked: [],
                  }
                : item,
            ),
          },
      );
      toast.success(
        t('status.interviewAt', {
          at: format.dateTime(new Date(iso), WHEN),
        }),
      );
    },
  });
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
  const blocker =
    scheduled === ''
      ? t('slots.needTime')
      : !meetValid && !linkShown
        ? t('meet.invalid')
        : null;
  const blockedBy = timeError
    ? `${timeId}-error`
    : minutes === null
      ? `${durationId}-error`
      : !meetValid
        ? `${meetId}-error`
        : undefined;
  return (
    <PipelineFormDialog
      title={t('schedule.title')}
      description={candidate.fullName}
      consequence={[
        t('schedule.consequenceStage', { stage: stages('TL_INTERVIEW') }),
      ]}
      confirmLabel={t('schedule.title')}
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
        if (Date.parse(iso) <= at) return;
        setSent(scheduled);
        submit({
          expectedVersion: application.version,
          scheduledAt: iso,
          durationMinutes: minutes,
          meetUrl: meetUrl.trim(),
        });
      }}
    >
      {application.teamLeadName && (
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
