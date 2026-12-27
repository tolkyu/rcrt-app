'use client';

import { CalendarPlus, ChevronRight, ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useIcsDownload } from '@/components/calendar/use-ics-download';
import { Button } from '@/components/ui/button';
import { DATE_ONLY } from '@/lib/format';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import {
  plannedInterview,
  repeatedNoShow,
} from './candidate-pipeline-interview';

type Application = CandidateCard['applications'][number];
type Interview = NonNullable<Application['interview']>;

const CLOCK = { hour: '2-digit', minute: '2-digit' } as const;
const SLOT = {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  ...CLOCK,
} as const;
const MINUTE_MS = 60_000;

const endOf = ({ scheduledAt, durationMinutes }: Interview) =>
  Date.parse(scheduledAt) + durationMinutes * MINUTE_MS;

function Planned({
  interview,
  teamLeadName,
}: {
  interview: Interview;
  teamLeadName: string | null | undefined;
}) {
  const t = useTranslations('applications.pipeline.interview');
  const format = useFormatter();
  const [openedAt] = useState(() => Date.now());
  const time = [interview.scheduledAt, endOf(interview)]
    .map((value) => format.dateTime(new Date(value), CLOCK))
    .join('–');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <p className="break-words">
        {[time, teamLeadName].filter(Boolean).join(' · ')}
      </p>
      {interview.meetUrl && (
        <Button
          asChild
          variant={openedAt < endOf(interview) ? 'outline' : 'ghost'}
          className="h-11"
        >
          <a href={interview.meetUrl} target="_blank" rel="noopener noreferrer">
            {t('join')}
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        </Button>
      )}
      {interview.id && <AddToCalendar interviewId={interview.id} />}
    </div>
  );
}

function AddToCalendar({ interviewId }: { interviewId: string }) {
  const t = useTranslations('applications.pipeline.interview');
  const ics = useIcsDownload();
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="h-11"
        aria-busy={ics.busyId !== null || undefined}
        onClick={() => void ics.download(interviewId, 'interviews')}
      >
        <CalendarPlus aria-hidden="true" className="size-4" />
        {t('addToCalendar')}
      </Button>
      {ics.failedId && (
        <p role="alert" className="text-error-text basis-full">
          {t('downloadFailed')}
        </p>
      )}
    </>
  );
}

function Request({
  request,
}: {
  request: NonNullable<Interview['reschedule']>;
}) {
  const t = useTranslations('applications.pipeline');
  const format = useFormatter();
  const countered = request.status === 'PENDING_TL';
  const slots = (countered ? request.counterSlots : request.slots) ?? [];
  if (slots.length === 0 && !request.comment) return null;
  return (
    <div className="text-sm break-words">
      <p className="text-muted-foreground text-xs">
        {t(countered ? 'interview.countered' : 'interview.requested')}
      </p>
      <ul>
        {slots.map((slot) => (
          <li key={slot}>{format.dateTime(new Date(slot), SLOT)}</li>
        ))}
      </ul>
      {request.comment && (
        <p className="mt-1 whitespace-pre-line">{request.comment}</p>
      )}
    </div>
  );
}

function Result({
  interview,
  lined,
}: {
  interview: Interview;
  lined: boolean;
}) {
  const t = useTranslations('candidates.history.events');
  const labels = useTranslations('applications.pipeline.interview');
  const format = useFormatter();
  const key =
    interview.result === 'PASS' ? 'interviewPassed' : 'interviewFailed';
  return (
    <div className="flex flex-col gap-1 text-sm">
      {lined && (
        <p className="font-medium">
          {[
            t(interview.recordedOnBehalf ? `${key}OnBehalf` : key),
            interview.completedAt &&
              format.dateTime(new Date(interview.completedAt), DATE_ONLY),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {interview.feedback && (
        <details className="group break-words">
          <summary className="focus-visible:ring-ring flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 group-open:rotate-90"
            />
            {labels('feedback')}
          </summary>
          <p className="whitespace-pre-line">{interview.feedback}</p>
        </details>
      )}
    </div>
  );
}

export default function CandidatePipelineInterviewBlock({
  application,
  onReject,
  children,
}: {
  application: Application;
  onReject: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations('applications.pipeline.interview');
  const tClose = useTranslations('candidates.close');
  const { interview, stage } = application;
  if (!interview) return null;
  const planned = plannedInterview(application);
  const repeated = repeatedNoShow(application);
  return (
    <>
      {planned && (
        <Planned
          interview={interview}
          teamLeadName={application.teamLeadName}
        />
      )}
      {planned && children && (
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {children}
        </div>
      )}
      {planned && interview.reschedule && (
        <Request request={interview.reschedule} />
      )}
      {repeated && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p>{t('secondNoShow')}</p>
          <Button
            type="button"
            variant="destructive-soft"
            className="h-11"
            onClick={onReject}
          >
            {tClose('reject')}
          </Button>
        </div>
      )}
      {interview.status === 'COMPLETED' && interview.result && (
        <Result interview={interview} lined={stage !== 'POLYGRAPH'} />
      )}
    </>
  );
}
