'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import {
  adoptVacancyDetail,
  noteVacancyWriteFailure,
  watchVacancyAccess,
} from '@/lib/vacancy-detail-cache';
import { readCurrentVacancy, refreshVacancy } from '@/lib/vacancy-refresh';
import { detailSchema } from '@/lib/vacancy-team';
import { useSubmissionLock } from './use-submission-lock';

export function useChangePriorityOverride(
  vacancy: Pick<VacancyDetail, 'id' | 'number'>,
) {
  const t = useTranslations('vacancies.priorityOverride');
  const tRetry = useTranslations('vacancies.urgency.toast');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const { id } = vacancy;
  const toastOptions = { id: `priority:${id}` };
  const key = queryKeys.vacancy(id);

  const announce = (error: unknown, retry: () => void) => {
    const status = error instanceof ApiError ? error.status : null;
    const code = error instanceof ApiError ? error.code : null;
    const again = { label: tRetry('retry'), onAction: retry };
    if (code === 'STALE_STATE')
      toast.warning(t('toast.stale'), {
        ...toastOptions,
        description: t('toast.staleDescription'),
      });
    else if (code === 'VACANCY_CLOSED' || code === 'VACANCY_NOT_OPEN')
      toast.error(t('closed'), toastOptions);
    else if (code === 'VACANCY_WITHOUT_TEAM_LEAD')
      toast.error(t('noTeamLead'), toastOptions);
    else if (status === 401 || status === 403)
      toast.error(t('toast.forbidden'), toastOptions);
    else if (status === 404) toast.error(t('toast.gone'), toastOptions);
    else if (status === 429)
      toast.warning(t('toast.rateLimited'), toastOptions);
    else
      toast.error(t(status === null ? 'toast.noConnection' : 'toast.failed'), {
        ...toastOptions,
        description: t(
          status === null
            ? 'toast.noConnectionDescription'
            : 'toast.failedDescription',
        ),
        action: again,
      });
  };

  const write = async (priority: number | null, seenVersion: number) => {
    const stillAllowed = watchVacancyAccess(queryClient, id);
    await queryClient.cancelQueries({ queryKey: key, exact: true });
    const before = queryClient.getQueryData<VacancyDetail>(key);
    if (before?.teamLeadPriority)
      queryClient.setQueryData<VacancyDetail>(key, {
        ...before,
        teamLeadPriority: { ...before.teamLeadPriority, override: priority },
      });
    try {
      const detail = await apiRequest(
        `/vacancies/${encodeURIComponent(id)}/team-lead-priority`,
        {
          method: 'PUT',
          body: { priority, expectedVersion: seenVersion },
          schema: detailSchema,
        },
      );
      await adoptVacancyDetail(queryClient, detail, stillAllowed);
      void refreshVacancy(queryClient, id);
      toast.success(t('toast.saved'), {
        ...toastOptions,
        description: vacancy.number,
      });
    } catch (error) {
      queryClient.setQueryData<VacancyDetail>(key, (current) =>
        current && before && current.version === before.version
          ? before
          : current,
      );
      noteVacancyWriteFailure(queryClient, error, id);
      announce(error, () => save(priority, seenVersion));
      if (error instanceof ApiError && error.code === 'STALE_STATE')
        await readCurrentVacancy(queryClient, id);
      if (error instanceof ApiError) void refreshVacancy(queryClient, id);
    }
  };

  const save = (priority: number | null, seenVersion: number) => {
    if (!tryLock()) return;
    setPending(true);
    write(priority, seenVersion)
      .catch(() => toast.error(t('toast.failed'), toastOptions))
      .finally(() => {
        busyRef.current = false;
        if (mountedRef.current) setPending(false);
      });
  };

  return { pending, save };
}
