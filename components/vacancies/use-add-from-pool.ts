'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { cloneSuggestionQueries, queryKeys } from '@/lib/query-keys';
import { useAddApplication } from './use-add-application';

export function useAddFromPool(vacancyId: string) {
  const t = useTranslations('vacancies.pool');
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.vacancyApplicationsAll(vacancyId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.vacancyHistory(vacancyId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.vacancy(vacancyId),
        exact: true,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.candidatesAll() }),
      queryClient.invalidateQueries(cloneSuggestionQueries),
    ]);
  const { pending, warning, clearWarning, add } = useAddApplication({
    toastId: `pool:${vacancyId}`,
    texts: { added: t('added'), failure: (failure) => t(`failure.${failure}`) },
    refresh,
  });
  return {
    pendingId: pending?.candidateId ?? null,
    warning,
    clearWarning,
    add: (candidateId: string, fullName: string, ownerId?: string) =>
      add(
        { vacancyId, candidateId, ...(ownerId ? { ownerId } : {}) },
        fullName,
      ),
  };
}
