'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';
import {
  addFromPoolRequest,
  classifyPoolAddFailure,
  type PoolAddFailure,
} from '@/lib/vacancy-pool-add';
import { useSubmissionLock } from './use-submission-lock';

export type PoolAddResult = 'added' | 'refresh' | 'closed' | 'stay';

const REFRESH: readonly PoolAddFailure[] = ['inGroup', 'mismatch'];
const CLOSED: readonly PoolAddFailure[] = ['notOpen', 'forbidden', 'gone'];

export function useAddFromPool(vacancyId: string) {
  const t = useTranslations('vacancies.pool');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const keys = useRef(new Map<string, string>());
  const [pendingId, setPendingId] = useState<string | null>(null);

  const refreshCard = () =>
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
    ]);

  const add = async (
    candidateId: string,
    fullName: string,
  ): Promise<PoolAddResult | null> => {
    if (!tryLock()) return null;
    setPendingId(candidateId);
    const key = keys.current.get(candidateId) ?? crypto.randomUUID();
    keys.current.set(candidateId, key);
    const toastId = `pool:${vacancyId}`;
    try {
      await addFromPoolRequest(vacancyId, candidateId, key);
      keys.current.delete(candidateId);
      if (mountedRef.current)
        toast.success(t('added'), { description: fullName, id: toastId });
      await refreshCard();
      return 'added';
    } catch (error) {
      const failure = classifyPoolAddFailure(error);
      if (failure !== 'network') keys.current.delete(candidateId);
      if (mountedRef.current)
        toast.error(t(`failure.${failure}`), { id: toastId });
      if (CLOSED.includes(failure)) {
        await refreshCard();
        return 'closed';
      }
      return REFRESH.includes(failure) ? 'refresh' : 'stay';
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPendingId(null);
    }
  };

  return { pendingId, add };
}
