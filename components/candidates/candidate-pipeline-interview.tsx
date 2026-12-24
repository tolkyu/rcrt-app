'use client';

import { CalendarX, Clock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { InterviewKind } from '@/lib/application-pipeline';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { cn } from '@/lib/utils';
import type { PipelineMenuItem } from './candidate-pipeline-menu';

type Application = CandidateCard['applications'][number];

const BUTTONS = [
  ['notPass', 'TL_INTERVIEW_REJECT', 'destructive-soft'],
  ['pass', 'TL_INTERVIEW_PASS', 'default'],
  ['counterTime', 'COUNTER_PROPOSE', 'outline'],
  ['requestTime', 'REQUEST_RESCHEDULE', 'outline'],
  ['changeTime', 'INTERVIEW_UPDATE', 'default'],
  ['acceptCounter', 'TL_CONFIRM_COUNTER', 'default'],
  ['confirmTime', 'CONFIRM_RESCHEDULE', 'default'],
] as const;

const has = (application: Application, code: string) =>
  application.actions.some((item) => item.action === code);

const buttonsOf = (application: Application) =>
  BUTTONS.filter(
    ([kind, code]) =>
      has(application, code) &&
      !(kind === 'changeTime' && application.interview?.reschedule),
  );

export const hasInterviewButtons = (application: Application) =>
  buttonsOf(application).length > 0;

export const interviewMenuItems = (
  application: Application,
): readonly PipelineMenuItem[] => [
  ...(has(application, 'CHANGE_SCREENING')
    ? (['changeScreening'] as const)
    : []),
  ...(has(application, 'INTERVIEW_UPDATE') && application.interview?.reschedule
    ? (['changeTime'] as const)
    : []),
  ...(has(application, 'MARK_NO_SHOW')
    ? (['noShowCandidate', 'noShowTl'] as const)
    : []),
];

export const repeatedNoShow = (application: Application) =>
  application.stage === 'TL_INTERVIEW' &&
  application.interview?.status === 'NO_SHOW_CANDIDATE' &&
  (application.candidateNoShows ?? 0) >= 2 &&
  application.canReject;

export const plannedInterview = ({ stage, interview }: Application) =>
  stage === 'TL_INTERVIEW' &&
  (interview?.status === 'SCHEDULED' ||
    interview?.status === 'RESCHEDULE_PENDING');

export const hasInterviewBlock = (application: Application) => {
  const { interview, stage } = application;
  if (!interview) return false;
  return (
    plannedInterview(application) ||
    repeatedNoShow(application) ||
    (interview.status === 'COMPLETED' &&
      interview.result !== null &&
      (stage !== 'POLYGRAPH' || Boolean(interview.feedback)))
  );
};

export const awaitsResult = (application: Application) =>
  has(application, 'TL_INTERVIEW_PASS') ||
  has(application, 'TL_INTERVIEW_REJECT') ||
  Boolean(
    application.blocked?.some((item) => item.action === 'TL_INTERVIEW_PASS'),
  );

const missedKey = (application: Application) =>
  application.interview?.status === 'NO_SHOW_CANDIDATE'
    ? ('noShowCandidate' as const)
    : application.interview?.status === 'NO_SHOW_TL'
      ? ('noShowTl' as const)
      : null;

export function useInterviewStatusLine(application: Application) {
  const t = useTranslations('applications.pipeline.interview');
  const key = missedKey(application);
  return key === null ? null : t(key);
}

export function InterviewChip({ application }: { application: Application }) {
  const t = useTranslations('applications.pipeline.interview');
  const missed = missedKey(application) !== null;
  if (!missed && !application.interview?.reschedule) return null;
  const Icon = missed ? CalendarX : Clock;
  return (
    <span className="bg-warning-subtle text-warning-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
      <Icon aria-hidden="true" className="size-3.5" />
      {t(missed ? 'needsNewTime' : 'pendingReschedule')}
    </span>
  );
}

export function InterviewButtons({
  application,
  className,
  onOpen,
}: {
  application: Application;
  className?: string | undefined;
  onOpen: (kind: InterviewKind) => void;
}) {
  const t = useTranslations('applications.pipeline.interview');
  const countered = application.interview?.reschedule?.status === 'PENDING_TL';
  return buttonsOf(application).map(([kind, , variant]) => (
    <Button
      key={kind}
      data-card-action={kind}
      type="button"
      variant={variant}
      className={cn('h-11', className)}
      onClick={() => onOpen(kind)}
    >
      {kind === 'acceptCounter'
        ? t('confirmTime')
        : t(kind === 'requestTime' && countered ? 'counterTime' : kind)}
    </Button>
  ));
}
