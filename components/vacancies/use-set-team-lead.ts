'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { teamLeadKeys } from '@/lib/queries/team-leads';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import { setTeamLeadRequest } from '@/lib/vacancy-team';
import {
  refusalNext,
  useSeenVersion,
  useTeamWrite,
  type TeamNext,
} from './use-team-write';

export function useSetTeamLead(
  vacancy: Pick<
    VacancyDetail,
    'id' | 'number' | 'version' | 'vertical' | 'teamLead'
  >,
) {
  const t = useTranslations('vacancies.team.teamLeadDialog');
  const tConflict = useTranslations('vacancies.teamConflicts');
  const queryClient = useQueryClient();
  const write = useTeamWrite(vacancy.id);
  const { version, catchUp } = useSeenVersion(vacancy);

  const set = async (
    teamLead: {
      id: string;
      fullName: string;
    } | null,
  ): Promise<TeamNext | null> => {
    const outcome = await write.run(() =>
      setTeamLeadRequest(vacancy.id, teamLead?.id ?? null, version),
    );
    if (!outcome) return null;
    const id = `team:${vacancy.id}`;
    if (outcome.ok) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.candidateAll() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.candidatesAll() }),
      ]).catch(() => undefined);
      if (mountedRef.current)
        toast.success(
          t(teamLead ? (vacancy.teamLead ? 'saved' : 'done') : 'removed'),
          {
            description: teamLead
              ? t('doneDescription', {
                  number: vacancy.number,
                  name: teamLead.fullName,
                })
              : t('removedDescription', { number: vacancy.number }),
            id,
          },
        );
      return 'done';
    }
    if (outcome.failure === 'teamLeadSet') {
      toast.warning(tConflict('TEAM_LEAD_ALREADY_SET'), { id });
      return 'closed';
    }
    if (outcome.failure === 'stale') catchUp();
    // An ineligible pick means the Team Lead list is out of date; the dialog shows the fresh one without the pick.
    if (outcome.failure === 'invalid')
      void queryClient.invalidateQueries({
        queryKey: teamLeadKeys.assignable(vacancy.vertical.id),
      });
    return refusalNext(outcome.failure);
  };

  const { mountedRef } = write;
  return { ...write, set };
}
