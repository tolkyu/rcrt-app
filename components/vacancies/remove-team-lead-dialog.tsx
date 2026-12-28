'use client';

import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { useSetTeamLead } from './use-set-team-lead';
import {
  closeWhenDone,
  useFailureText,
  type TeamDialogProps,
} from './use-team-write';

export default function RemoveTeamLeadDialog({
  vacancy,
  onClose,
  onCloseAutoFocus,
}: TeamDialogProps & { vacancy: VacancyDetail }) {
  const t = useTranslations('vacancies.team.teamLeadDialog');
  const tTeam = useTranslations('vacancies.team');
  const tCommon = useTranslations('common');
  const failureText = useFailureText();
  const { pending, failure, set, mountedRef } = useSetTeamLead(vacancy);
  const counts = vacancy.teamLeadApplications;
  const active =
    (counts?.movable ?? 0) + (counts?.passed ?? 0) + (counts?.probation ?? 0);
  const retired = failure === 'teamLeadRemoveBlocked' || failure === 'closed';
  return (
    <ConfirmDialog
      open
      tone="destructive"
      retired={retired}
      onOpenChange={(open) => {
        if (!open) onClose(null);
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('removeTitle')}
      consequence={retired ? [] : [t('removeConsequence')]}
      confirmLabel={retired ? tCommon('close') : tTeam('remove')}
      pending={pending}
      error={failureText(
        failure,
        {
          closed: t('errors.closed'),
          stale: t('errors.stale'),
          teamLeadRemoveBlocked:
            active > 0
              ? tTeam('removeBlocked', { count: active })
              : t('errors.stale'),
        },
        ['teamLeadSet'],
      )}
      onConfirm={() => {
        if (retired) onClose(null);
        else closeWhenDone(set(null), mountedRef, onClose);
      }}
    />
  );
}
