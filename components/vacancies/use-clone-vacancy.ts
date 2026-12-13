'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { VACANCY_DRAFT_LIMIT } from '@/lib/schemas/vacancy';
import { toast } from '@/lib/toast';
import {
  classifyCloneFailure,
  cloneVacancyRequest,
  type CloneFailure,
} from '@/lib/vacancy-clone';
import { applyCreatedVacancy } from '@/lib/vacancy-create-result';
import {
  noteVacancyWriteFailure,
  watchVacancySession,
} from '@/lib/vacancy-detail-cache';
import { useSubmissionLock } from './use-submission-lock';

export function useCloneVacancy(source: { id: string; number: string }) {
  const t = useTranslations('vacancies.clone');
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const key = useRef<string | null>(null);
  const toastId = `clone:${source.id}`;

  const fail = (failure: CloneFailure) => {
    const copy = {
      draftLimit: t('draftLimit', { count: VACANCY_DRAFT_LIMIT }),
      rateLimited: t('rateLimited'),
      gone: t('gone'),
      forbidden: t('forbidden'),
      mfaRequired: t('mfaRequired'),
      failed: t('failedDescription'),
    }[failure];
    const action =
      failure === 'failed'
        ? { label: t('retry'), onAction: start }
        : failure === 'mfaRequired'
          ? {
              label: t('verify'),
              onAction: () =>
                router.push(`/mfa/verify?next=${encodeURIComponent(pathname)}`),
            }
          : undefined;
    toast.error(failure === 'failed' ? t('failed') : t('refused'), {
      description: copy,
      id: toastId,
      ...(action ? { action } : {}),
    });
  };

  const run = async () => {
    key.current ??= crypto.randomUUID();
    const stillAllowed = watchVacancySession(queryClient);
    try {
      const created = await cloneVacancyRequest(source.id, key.current);
      key.current = null;
      await applyCreatedVacancy(queryClient, created, stillAllowed);
      const href = `/vacancies/${created.id}`;
      toast.success(t('done'), {
        description: t('doneDescription', {
          number: created.number,
          source: source.number,
        }),
        id: toastId,
        ...(mountedRef.current
          ? {}
          : {
              action: { label: t('open'), onAction: () => router.push(href) },
            }),
      });
      if (mountedRef.current) router.push(href);
    } catch (error) {
      noteVacancyWriteFailure(queryClient, error, source.id);
      const failure = classifyCloneFailure(error);
      if (failure === 'draftLimit' || failure === 'gone') key.current = null;
      fail(failure);
    }
  };

  function start() {
    if (!tryLock()) return;
    setPending(true);
    run()
      .catch(() => undefined)
      .finally(() => {
        busyRef.current = false;
        if (mountedRef.current) setPending(false);
      });
  }

  return { pending, clone: start };
}
