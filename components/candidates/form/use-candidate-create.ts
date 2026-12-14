'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CandidateSendModule } from '@/lib/candidate-form-load';
import type { PossibleDuplicate } from '@/lib/schemas/candidate-possible-duplicate';
import { toast } from '@/lib/toast';
import {
  loadCandidateSubmit,
  type CandidateResultsModule,
} from './load-candidate-submit';
import type {
  CandidateDuplicate,
  CreatedCandidate,
} from './candidate-create-run';
import type { CandidateFormHandle } from './use-candidate-form';

export function useCandidateCreate(
  handle: CandidateFormHandle,
  actorId: string,
) {
  const t = useTranslations('candidates');
  const router = useRouter();
  const queryClient = useQueryClient();
  const attempts = useRef<ReturnType<
    CandidateSendModule['createAttemptKeys']
  > | null>(null);
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<CandidateResultsModule | null>(null);
  const [duplicate, setDuplicate] = useState<CandidateDuplicate | null>(null);
  const [matches, setMatches] = useState<readonly PossibleDuplicate[]>([]);
  const [verticalGone, setVerticalGone] = useState(false);
  const [created, setCreated] = useState<CreatedCandidate | null>(null);
  const { form, lock, clearSummaryList } = handle;
  const { subscribe } = form;

  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: () => {
          setDuplicate(null);
          setMatches([]);
          setVerticalGone(false);
          clearSummaryList();
        },
      }),
    [subscribe, clearSummaryList],
  );

  const unlock = () => {
    lock.release();
    flushSync(() => setPending(false));
  };
  const offline = (retry: () => void) =>
    toast.error(t('form.toast.noConnection'), {
      description: t('form.toast.noConnectionDescription'),
      action: {
        label: t('form.toast.retry'),
        onAction: () => {
          if (lock.mountedRef.current) retry();
        },
      },
    });

  const submit = async (confirmed: boolean) => {
    if (created || !lock.tryLock()) return;
    setPending(true);
    let lib: CandidateSendModule;
    let loaded: CandidateResultsModule;
    try {
      [lib, loaded] = await loadCandidateSubmit();
    } catch {
      if (!lock.mountedRef.current) return;
      unlock();
      offline(() => void submit(confirmed));
      return;
    }
    if (!lock.mountedRef.current) return;
    setResults(loaded);
    await loaded.submitCandidate(
      {
        lib,
        actorId,
        handle,
        queryClient,
        router,
        attempts,
        t,
        unlock,
        offline,
        retry: () => void submit(true),
        setPending,
        setDuplicate,
        setMatches,
        setVerticalGone,
        setCreated,
      },
      confirmed,
    );
  };

  return {
    pending,
    results,
    duplicate,
    matches,
    verticalGone,
    created,
    submit,
  };
}
