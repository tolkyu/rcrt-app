'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { assignableTeamLeadsQuery } from '@/lib/queries/team-leads';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import {
  PickerLoading,
  TeamAlert,
  TeamDialogShell,
  TeamSubmit,
} from './team-dialog-shell';
import { useSetTeamLead } from './use-set-team-lead';
import {
  closeWhenDone,
  useFailureText,
  type TeamDialogProps,
} from './use-team-write';

export default function TeamLeadDialog({
  vacancy,
  onClose,
  onCloseAutoFocus,
}: TeamDialogProps & { vacancy: VacancyDetail }) {
  const t = useTranslations('vacancies.team.teamLeadDialog');
  const tTeam = useTranslations('vacancies.team');
  const failureText = useFailureText();
  const verticalId = vacancy.vertical.id;
  const query = useQuery({
    ...assignableTeamLeadsQuery(verticalId),
    refetchOnMount: 'always',
  });
  const { pending, failure, set, mountedRef } = useSetTeamLead(vacancy);
  const [choice, setChoice] = useState(vacancy.teamLead?.id ?? '');
  const conditionId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const items = query.data?.items ?? [];
  const loaded = query.data !== undefined;
  const chosen = items.find((item) => item.id === choice);
  const changed = chosen !== undefined && chosen.id !== vacancy.teamLead?.id;
  const movable =
    (vacancy.teamLeadApplications?.movable ?? 0) +
    (vacancy.teamLeadApplications?.probation ?? 0);
  const passed = vacancy.teamLeadApplications?.passed ?? 0;
  const retired = failure === 'teamLeadChangeBlocked';
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!loaded) return;
    const body = bodyRef.current;
    if (body && !body.contains(document.activeElement))
      body.querySelector<HTMLElement>('[role="radio"]')?.focus();
  }, [loaded]);

  useEffect(() => {
    if (retired) closeRef.current?.focus();
  }, [retired]);

  const submit = () => {
    if (changed) closeWhenDone(set(chosen), mountedRef, onClose);
  };
  const closed = failure === 'closed';
  const empty = loaded && items.length === 0;
  const inline = failureText(
    failure,
    {
      closed: t('errors.closed'),
      stale: t('errors.stale'),
      invalid: t('errors.invalid'),
      teamLeadChangeBlocked:
        passed > 0
          ? tTeam('changeBlocked', { count: passed })
          : t('errors.stale'),
    },
    ['teamLeadSet'],
  );

  return (
    <TeamDialogShell
      title={t(vacancy.teamLead ? 'changeTitle' : 'title')}
      vacancy={vacancy}
      pending={pending}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button
            ref={closeRef}
            variant="outline"
            onClick={() => onClose(null)}
            disabled={pending}
          >
            {closed || empty || retired ? t('close') : t('cancel')}
          </Button>
          {!closed && !empty && !retired && (
            <TeamSubmit
              blocked={!changed || query.isFetching}
              pending={pending}
              describedBy={conditionId}
              onClick={submit}
            >
              {t(vacancy.teamLead ? 'changeConfirm' : 'submit')}
            </TeamSubmit>
          )}
        </>
      }
    >
      <div ref={bodyRef} className="flex min-h-0 flex-col gap-4">
        {!vacancy.teamLead && (
          <p className="text-muted-foreground text-sm">{t('noteChange')}</p>
        )}
        {inline && (
          <TeamAlert
            onRetry={
              failure === 'network' || failure === 'failed' ? submit : undefined
            }
          >
            {inline}
          </TeamAlert>
        )}
        {query.isError && !retired && (
          <TeamAlert onRetry={() => void query.refetch()}>
            {t('loadFailed')}
          </TeamAlert>
        )}
        {query.isPending && !retired && <PickerLoading label={t('loading')} />}
        {empty && !retired && (
          <div className="flex flex-col gap-1">
            <p className="text-foreground text-sm font-semibold">
              {t('emptyTitle')}
            </p>
            <p className="text-muted-foreground text-sm">
              {t('emptyDescription')}
            </p>
          </div>
        )}
        {loaded && !empty && !closed && !retired && (
          <>
            <RadioGroup
              aria-label={t('list', { vertical: vacancy.vertical.name })}
              value={choice}
              onValueChange={setChoice}
              disabled={pending}
            >
              {items.map((item) => (
                <RadioGroupItem
                  key={item.id}
                  id={`team-lead-${item.id}`}
                  value={item.id}
                  label={
                    <span className="flex items-center gap-3 [overflow-wrap:anywhere]">
                      <Avatar name={item.fullName} />
                      {item.fullName}
                      {item.priority !== null && (
                        <span className="text-muted-foreground">
                          {t('priority', { priority: item.priority })}
                        </span>
                      )}
                      {item.id === vacancy.teamLead?.id && (
                        <span className="text-muted-foreground text-xs">
                          {t('current')}
                        </span>
                      )}
                    </span>
                  }
                />
              ))}
            </RadioGroup>
            {vacancy.teamLead && movable > 0 && (
              <p className="text-sm">
                {t('changeConsequence', { count: movable })}
              </p>
            )}
            {!changed && (
              <p
                id={conditionId}
                className="text-muted-foreground-strong text-xs"
              >
                {t('condition')}
              </p>
            )}
          </>
        )}
      </div>
    </TeamDialogShell>
  );
}
