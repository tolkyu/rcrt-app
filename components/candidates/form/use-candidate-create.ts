'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  loadCandidateSend,
  type CandidateSendModule,
} from '@/lib/candidate-form-load';
import type { CandidateCreateBody } from '@/lib/candidate-form-parse';
import type { PossibleDuplicate } from '@/lib/schemas/candidate-possible-duplicate';
import { toast } from '@/lib/toast';
import type { CandidateFormHandle } from './use-candidate-form';

export function useCandidateCreate(handle: CandidateFormHandle) {
  const t = useTranslations('candidates');
  const router = useRouter();
  const queryClient = useQueryClient();
  const attempts = useRef<ReturnType<
    CandidateSendModule['createAttemptKeys']
  > | null>(null);
  const [pending, setPending] = useState(false);
  const [duplicate, setDuplicate] = useState<{
    candidateId: string | null;
    attempt: number;
  } | null>(null);
  const [matches, setMatches] = useState<readonly PossibleDuplicate[]>([]);
  const [verticalGone, setVerticalGone] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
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
    lock.busyRef.current = false;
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

  const send = async (
    lib: CandidateSendModule,
    body: CandidateCreateBody,
    retried: boolean,
  ) => {
    attempts.current ??= lib.createAttemptKeys();
    try {
      const card = await lib.createCandidate(
        queryClient,
        body,
        attempts.current.keyFor(body),
      );
      if (!lock.mountedRef.current) return;
      toast.success(t('create.created'), { description: card.fullName });
      setCreatedId(card.id);
      setPending(false);
    } catch (error) {
      if (!lock.mountedRef.current) return;
      const failure = lib.classifyCandidateFailure(error);
      if (failure.type === 'keyReused' && !retried) {
        attempts.current.reset();
        await send(lib, body, true);
        return;
      }
      unlock();
      switch (failure.type) {
        case 'fields':
          handle.showErrors(failure.errors);
          break;
        case 'duplicate':
          setDuplicate((current) => ({
            candidateId: failure.candidateId,
            attempt: (current?.attempt ?? 0) + 1,
          }));
          break;
        case 'gone':
          setVerticalGone(true);
          router.refresh();
          break;
        case 'session':
          router.refresh();
          break;
        case 'forbidden':
          toast.error(t('form.toast.forbidden'));
          router.refresh();
          break;
        case 'rateLimited':
          toast.warning(t('form.toast.rateLimited'));
          break;
        case 'network':
          offline(() => void submit(true));
          break;
        default:
          toast.error(t('form.toast.failed'), {
            description: t('form.toast.failedDescription'),
          });
      }
    }
  };

  const submit = async (confirmed: boolean) => {
    if (createdId || !lock.tryLock()) return;
    setPending(true);
    let lib: CandidateSendModule;
    try {
      lib = await loadCandidateSend();
    } catch {
      if (!lock.mountedRef.current) return;
      unlock();
      offline(() => void submit(confirmed));
      return;
    }
    if (!lock.mountedRef.current) return;
    const parsed = lib.parseCandidateForm(
      form.getValues(),
      handle.summaryRef.current,
      { sourcer: handle.sourcer, now: new Date() },
    );
    if (!parsed.ok) {
      unlock();
      handle.showErrors(parsed.errors);
      return;
    }
    clearSummaryList();
    setDuplicate(null);
    setMatches([]);
    if (!confirmed) {
      const found = await lib
        .lookupPossibleDuplicates(parsed.body)
        .catch(() => []);
      if (!lock.mountedRef.current) return;
      if (found.length > 0) {
        unlock();
        setMatches(found);
        return;
      }
    }
    await send(lib, parsed.body, false);
  };

  return { pending, duplicate, matches, verticalGone, createdId, submit };
}
