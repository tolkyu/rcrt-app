'use client';

import { useRef, useState } from 'react';
import {
  addToVacancyRequest,
  classifyAddFailure,
  type AddFailure,
} from '@/lib/application-add';
import { toast } from '@/lib/toast';
import { useSubmissionLock } from './use-submission-lock';

export type AddResult = 'added' | 'refresh' | 'closed' | 'stay';

const REFRESH: readonly AddFailure[] = ['inGroup', 'mismatch'];
const CLOSED: readonly AddFailure[] = ['notOpen', 'forbidden', 'gone'];

export interface AddApplicationTexts {
  readonly added: string;
  readonly failure: (failure: AddFailure) => string;
}

export interface AddTarget {
  readonly vacancyId: string;
  readonly candidateId: string;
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
  const [pending, setPending] = useState<AddTarget | null>(null);

  const add = async (
    target: AddTarget,
    label: string,
  ): Promise<AddResult | null> => {
    if (!tryLock()) return null;
    setPending(target);
    const slot = `${target.vacancyId}:${target.candidateId}`;
    const key = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, key);
    try {
      await addToVacancyRequest(target.vacancyId, target.candidateId, key);
      keys.current.delete(slot);
      if (mountedRef.current)
        toast.success(texts.added, { description: label, id: toastId });
      await refresh(target);
      return 'added';
    } catch (error) {
      const failure = classifyAddFailure(error);
      if (failure !== 'network') keys.current.delete(slot);
      if (mountedRef.current)
        toast.error(texts.failure(failure), { id: toastId });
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

  return { pending, add };
}
