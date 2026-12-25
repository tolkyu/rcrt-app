'use client';

import { useTranslations } from 'next-intl';
import { lazy, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { LazyDialog } from './lazy-dialog';
import { StepUpAction } from './step-up-action';
import { useChangePriorityOverride } from './use-change-priority-override';

const PriorityOverrideDialog = lazy(() => import('./priority-override-dialog'));

export default function PriorityOverrideSection({
  vacancy,
  preview,
}: {
  vacancy: VacancyDetail;
  preview: boolean;
}) {
  const t = useTranslations('vacancies.priorityOverride');
  const Heading = preview ? 'h3' : 'h2';
  const headingId = `vacancy-priority-${preview ? 'preview' : 'detail'}`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { pending, save } = useChangePriorityOverride(vacancy);
  const facts = vacancy.teamLeadPriority;
  if (!facts) return null;
  const { override, leadPriority, state } = facts;
  const effective = override ?? leadPriority;
  const button = (
    <Button
      ref={buttonRef}
      variant="outline"
      className="h-11"
      aria-busy={pending || undefined}
      onClick={() => {
        if (!pending) setOpen(true);
      }}
    >
      {t('change')}
    </Button>
  );
  return (
    <section aria-labelledby={headingId}>
      <Heading id={headingId} className="mb-2 text-sm font-semibold">
        {t('title')}
      </Heading>
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        {effective === null ? (
          <span>{t('none')}</span>
        ) : (
          <>
            <Badge tone={override === null ? 'neutral' : 'brand'}>
              {t('value', { priority: effective })}
            </Badge>
            <span className="text-muted-foreground">
              {t(override === null ? 'inherited' : 'overridden')}
            </span>
          </>
        )}
      </p>
      {state === 'EDITABLE' && button}
      {state === 'MFA' && <StepUpAction>{button}</StepUpAction>}
      {(state === 'CLOSED' || state === 'NO_TEAM_LEAD') && (
        <DisabledReason
          reason={t(state === 'CLOSED' ? 'closed' : 'noTeamLead')}
        >
          {button}
        </DisabledReason>
      )}
      <LazyDialog
        open={open}
        failedMessage={t('unavailable')}
        onFailed={() => setOpen(false)}
      >
        <PriorityOverrideDialog
          vacancy={vacancy}
          onSave={save}
          onClose={() => setOpen(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            buttonRef.current?.focus();
          }}
        />
      </LazyDialog>
    </section>
  );
}
