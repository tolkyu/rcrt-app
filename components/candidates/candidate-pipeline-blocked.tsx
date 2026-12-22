'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import type { BlockReasonCode } from '@/lib/application-actions';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

type Application = CandidateCard['applications'][number];

const BLOCK_TEXT = {
  VACANCY_ON_HOLD: 'error.onHold',
  VACANCY_CLOSED: 'error.notOpen',
  NO_TEAM_LEAD: 'error.noTeamLead',
} as const satisfies Partial<Record<BlockReasonCode, string>>;

const BUTTON = {
  START_SCREENING: { card: 'start', label: 'actions.start' },
  SUBMIT_TO_TL: { card: 'submit', label: 'actions.submit' },
  TL_ACCEPT: { card: 'accept', label: 'actions.accept' },
} as const;

export default function CandidatePipelineBlocked({
  application,
  canSetTeamLead,
}: {
  application: Application;
  canSetTeamLead: boolean;
}) {
  const t = useTranslations('applications.pipeline');
  return (application.blocked ?? []).map(({ action, reason }) =>
    reason === 'OTHER_OWNER' ? (
      <p
        key={action}
        className="text-muted-foreground flex min-h-11 items-center text-sm"
      >
        {t('blocked.otherOwner', { owner: application.owner.fullName })}
      </p>
    ) : (
      <div key={action} className="flex flex-col gap-1.5">
        <DisabledReason reason={t(BLOCK_TEXT[reason])}>
          <Button
            data-card-action={BUTTON[action].card}
            type="button"
            className="h-11"
          >
            {t(BUTTON[action].label)}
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
