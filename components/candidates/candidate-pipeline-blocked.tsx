'use client';

import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { blockTextKey } from '@/lib/application-actions';
import { DATE_ONLY } from '@/lib/format';
import { kyivDayAfter, UNDO_DAYS } from '@/lib/pipeline-dates';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { moveBackTarget } from '@/server/domain/pipeline/transitions';

type Application = CandidateCard['applications'][number];

const BUTTON = {
  START_SCREENING: { card: 'start', label: 'actions.start' },
  SUBMIT_TO_TL: { card: 'submit', label: 'actions.submit' },
  TL_ACCEPT: { card: 'accept', label: 'actions.accept' },
  MOVE_BACK: { card: 'moveBack', label: 'menu.moveBack' },
  UNDO_REJECT: { card: 'undo', label: 'undo.action' },
  SCHEDULE_TL_INTERVIEW: { card: 'schedule', label: 'actions.schedule' },
  TL_INTERVIEW_PASS: { card: 'pass', label: 'interview.pass' },
  REQUEST_RESCHEDULE: { card: 'requestTime', label: 'interview.requestTime' },
  COUNTER_PROPOSE: { card: 'counterTime', label: 'interview.counterTime' },
  INTERVIEW_UPDATE: { card: 'changeTime', label: 'interview.changeTime' },
  CONFIRM_RESCHEDULE: { card: 'confirmTime', label: 'interview.confirmTime' },
  TL_CONFIRM_COUNTER: { card: 'acceptCounter', label: 'interview.confirmTime' },
} as const;

const hasButton = (action: string): action is keyof typeof BUTTON =>
  action in BUTTON;

export default function CandidatePipelineBlocked({
  application,
  canSetTeamLead,
}: {
  application: Application;
  canSetTeamLead: boolean;
}) {
  const t = useTranslations('applications.pipeline');
  const tStages = useTranslations('candidates.stages');
  const label = (action: keyof typeof BUTTON) => {
    const target =
      action === 'MOVE_BACK' ? moveBackTarget(application.stage) : null;
    return target
      ? t('menu.moveBackTo', { stage: tStages(target) })
      : t(BUTTON[action].label);
  };
  const format = useFormatter();
  const expiredText = () =>
    t('undo.expired', {
      days: UNDO_DAYS,
      date: application.closedAt
        ? format.dateTime(
            new Date(
              `${kyivDayAfter(application.closedAt, UNDO_DAYS)}T12:00:00Z`,
            ),
            DATE_ONLY,
          )
        : '',
    });
  const blocked = (application.blocked ?? []).flatMap(({ action, reason }) =>
    hasButton(action) ? [{ action, reason }] : [],
  );
  return blocked.map(({ action, reason }) =>
    reason === 'OTHER_OWNER' ? (
      <p
        key={action}
        className="text-muted-foreground flex min-h-11 items-center text-sm"
      >
        {t('blocked.otherOwner', { owner: application.owner.fullName })}
      </p>
    ) : (
      <div key={action} className="flex flex-col gap-1.5">
        <DisabledReason
          helper={
            !(
              application.stage === 'TL_INTERVIEW' &&
              application.vacancyWarning &&
              reason !== 'UNDO_WINDOW_EXPIRED' &&
              ['error.onHold', 'error.notOpen'].includes(
                blockTextKey(action, reason),
              )
            )
          }
          reason={
            reason === 'UNDO_WINDOW_EXPIRED'
              ? expiredText()
              : t(blockTextKey(action, reason))
          }
        >
          <Button
            data-card-action={BUTTON[action].card}
            type="button"
            className="h-11"
          >
            {label(action)}
          </Button>
        </DisabledReason>
        {reason === 'NO_TEAM_LEAD' && canSetTeamLead && (
          <Link
            href={`/vacancies/${application.vacancy.id}`}
            className="text-primary text-sm underline-offset-4 hover:underline"
          >
            {t('blocked.toVacancy')}
          </Link>
        )}
      </div>
    ),
  );
}
