'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import {
  addToVacancyRequest,
  classifyAddFailure,
  type AddFailure,
} from '@/lib/application-add';
import { queryKeys } from '@/lib/query-keys';
import {
  mergeWarnings,
  warningsOfError,
  type PendingWarnings,
} from '@/lib/routing-warning-errors';
import { toast } from '@/lib/toast';
import { useSubmissionLock } from './use-submission-lock';

export type AddResult =
  'added' | 'refresh' | 'closed' | 'owner' | 'warning' | 'stay';

const REFRESH: readonly AddFailure[] = [
  'inGroup',
  'mismatch',
  'ownerNotAllowed',
];
const CLOSED: readonly AddFailure[] = ['notOpen', 'forbidden', 'gone'];

export interface AddApplicationTexts {
  readonly added: string | ((label: string) => string);
  readonly failure: (
    failure: Exclude<AddFailure, 'ownerRequired' | 'warning'>,
  ) => string;
}

export interface AddTarget {
  readonly vacancyId: string;
  readonly candidateId: string;
  readonly ownerId?: string;
}

export function useAddApplication({
  toastId,
  texts,
  refresh,
}: {
  toastId: string;
  texts: AddApplicationTexts;
  refresh: (target: AddTarget) => Promise<unknown>;
}) {
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const keys = useRef(new Map<string, string>());
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<AddTarget | null>(null);
  const [warning, setWarning] = useState<
    (PendingWarnings & { target: AddTarget }) | null
  >(null);
  const clearWarning = useCallback(() => setWarning(null), []);

  const add = async (
    target: AddTarget,
    label: string,
  ): Promise<AddResult | null> => {
    if (!tryLock()) return null;
    setPending(target);
    const known =
      warning?.target.vacancyId === target.vacancyId &&
      warning.target.candidateId === target.candidateId
        ? warning
        : null;
    if (!known) setWarning(null);
    const slot = `${target.vacancyId}:${target.candidateId}:${target.ownerId ?? ''}:${known?.codes.join() ?? ''}`;
    const key = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, key);
    try {
      await addToVacancyRequest(
        target.vacancyId,
        target.candidateId,
        key,
        target.ownerId,
        known?.codes,
      );
      keys.current.delete(slot);
      if (mountedRef.current) {
        if (typeof texts.added === 'string')
          toast.success(texts.added, { description: label, id: toastId });
        else toast.success(texts.added(label), { id: toastId });
      }
      await refresh(target);
      return 'added';
    } catch (error) {
      const failure = classifyAddFailure(error);
      if (failure !== 'network' && failure !== 'rateLimited')
        keys.current.delete(slot);
      if (failure === 'ownerRequired') return 'owner';
      if (failure === 'warning') {
        const next = warningsOfError(error);
        if (next) setWarning({ ...mergeWarnings(known, next), target });
        return 'warning';
      }
      if (mountedRef.current)
        toast.error(texts.failure(failure), { id: toastId });
      if (failure === 'ownerNotEligible') {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.applicationOwners(target.candidateId),
        });
        return 'owner';
      }
      if (CLOSED.includes(failure)) {
        await refresh(target);
        return 'closed';
      }
      return REFRESH.includes(failure) ? 'refresh' : 'stay';
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPending(null);
    }
  };

  return { pending, warning, clearWarning, add };
}
