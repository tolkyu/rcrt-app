'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState } from 'react';
import { isSessionLoss } from '@/lib/api-client';
import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { queryKeys } from '@/lib/query-keys';
import type {
  DeleteVacancyInput,
  VacancyDeletePreview,
} from '@/lib/schemas/vacancy-delete';
import { toast } from '@/lib/toast';
import { markVacancyClosed } from '@/lib/vacancy-closed';
import { noteVacancyWriteFailure } from '@/lib/vacancy-detail-cache';
import {
  applyDeleted,
  classifyDeleteFailure,
  deleteVacancyRequest,
  fetchDeletePreview,
  isRetryable,
  type DeleteFailure,
} from '@/lib/vacancy-delete';
import { withVacancySelection } from '@/lib/vacancy-filters';
import { useVacancyListHref } from '@/lib/vacancy-list-memory';
import { navigateVacancies } from '@/lib/vacancy-navigation';
import {
  blockerOf,
  dropGoneTargets,
  initialDraft,
  toDeleteBody,
  type DeleteDraft,
} from '@/lib/vacancy-delete-plan';
import { denialOf, useDeletePreviewAccess } from './use-delete-preview-access';
import { useSubmissionLock } from './use-submission-lock';

export interface DeleteSubject {
  readonly id: string;
  readonly number: string;
  readonly title: string;
}

interface Attempt {
  readonly signature: string;
  readonly body: DeleteVacancyInput;
  readonly key: string;
}

export function useDeleteVacancy(
  subject: DeleteSubject,
  preview: boolean,
  onDone: () => void,
) {
  const t = useTranslations('vacancies.deleteDialog');
  const router = useRouter();
  const listHref = useVacancyListHref();
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [draft, setDraft] = useState<DeleteDraft>(initialDraft);
  const [failure, setFailure] = useState<DeleteFailure | null>(null);
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const clearLocal = useCallback(() => {
    attempt.current = null;
    setDraft(initialDraft());
    setFailure(null);
  }, []);
  const access = useDeletePreviewAccess(subject.id, clearLocal);
  const previewKey = queryKeys.vacancyDeletePreview(subject.id);
  const listed = useQuery({
    queryKey: previewKey,
    queryFn: ({ signal }) => fetchDeletePreview(subject.id, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    enabled: access.denial === null,
  });
  const denial = access.denial ?? denialOf(listed.error);
  const previewFailure =
    denial === 'revoked'
      ? null
      : (denial ?? (listed.error ? classifyDeleteFailure(listed.error) : null));
  const data = denial ? undefined : listed.data;
  const blocker = data ? blockerOf(data, draft) : null;

  const reload = async () => {
    attempt.current = null;
    setDraft(initialDraft());
    await queryClient.invalidateQueries({ queryKey: previewKey });
  };

  const reloadTargets = async () => {
    attempt.current = null;
    await queryClient.invalidateQueries({ queryKey: previewKey });
    const fresh = queryClient.getQueryData<VacancyDeletePreview>(previewKey);
    if (fresh)
      setDraft((current) => dropGoneTargets(current, fresh.moveTargets));
  };

  const leaveVacancy = () => {
    toast.success(t('toast.done'), {
      description: t('toast.doneDescription', {
        number: subject.number,
        title: subject.title,
      }),
    });
    if (preview) {
      onDone();
      navigateVacancies(
        (current) => withVacancySelection(current, undefined),
        'replaceState',
      );
    } else {
      router.replace(listHref);
      router.refresh();
    }
  };

  const run = async () => {
    if (!data) return false;
    const signature = JSON.stringify(draft);
    const { body, key } =
      attempt.current?.signature === signature
        ? attempt.current
        : { body: toDeleteBody(data, draft), key: crypto.randomUUID() };
    attempt.current = { signature, body, key };
    try {
      await queryClient.cancelQueries({
        queryKey: queryKeys.vacancy(subject.id),
      });
      await deleteVacancyRequest(subject.id, body, key);
    } catch (error) {
      noteVacancyWriteFailure(queryClient, error, subject.id);
      const refused = isSessionLoss(error) ? 'revoked' : denialOf(error);
      if (refused) access.deny(refused);
      if (access.current()) return false;
      const next = classifyDeleteFailure(error);
      if (!isRetryable(next)) attempt.current = null;
      if (next === 'stale') await reload().catch(() => undefined);
      if (next === 'targetGone') await reloadTargets().catch(() => undefined);
      if (
        mountedRef.current &&
        !takeRefused(Object.values(refusedTexts(error, body))[0], setRefused)
      )
        setFailure(next);
      return false;
    }
    attempt.current = null;
    markVacancyClosed(queryClient, subject.id);
    if (mountedRef.current) {
      if (access.current()) onDone();
      else leaveVacancy();
    }
    applyDeleted(queryClient, subject).catch(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.vacanciesAll() }),
    );
    return true;
  };

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const submit = () => {
    if (!data || blocker || previewFailure || !tryLock()) return;
    setPending(true);
    setFailure(null);
    run().then((deleted) => {
      if (!deleted) release();
    }, release);
  };

  return {
    preview: data,
    loading: denial === null && listed.isPending,
    previewFailure,
    revoked: denial === 'revoked',
    reloadPreview: () => {
      attempt.current = null;
      return listed.refetch();
    },
    draft,
    setDraft: (next: DeleteDraft) => {
      setFailure(null);
      setDraft(next);
    },
    blocker,
    failure,
    refused,
    pending,
    submit,
  };
}
