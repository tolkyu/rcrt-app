'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { queryKeys } from '@/lib/query-keys';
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
  initialDraft,
  toDeleteBody,
  type DeleteDraft,
} from '@/lib/vacancy-delete-plan';
import { useSubmissionLock } from './use-submission-lock';

export interface DeleteSubject {
  readonly id: string;
  readonly number: string;
  readonly title: string;
}

interface Attempt {
  readonly signature: string;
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
  const attempt = useRef<Attempt | null>(null);
  const previewKey = queryKeys.vacancyDeletePreview(subject.id);
  const listed = useQuery({
    queryKey: previewKey,
    queryFn: ({ signal }) => fetchDeletePreview(subject.id, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const previewFailure = listed.error
    ? classifyDeleteFailure(listed.error)
    : null;
  const data = listed.data;
  const blocker = data ? blockerOf(data, draft) : null;

  const reload = async () => {
    attempt.current = null;
    setDraft(initialDraft());
    await queryClient.invalidateQueries({ queryKey: previewKey });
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
    const body = toDeleteBody(data, draft);
    const signature = JSON.stringify(body);
    const key =
      attempt.current?.signature === signature
        ? attempt.current.key
        : crypto.randomUUID();
    attempt.current = { signature, key };
    try {
      await queryClient.cancelQueries({
        queryKey: queryKeys.vacancy(subject.id),
      });
      await deleteVacancyRequest(subject.id, body, key);
    } catch (error) {
      noteVacancyWriteFailure(queryClient, error, subject.id);
      const next = classifyDeleteFailure(error);
      if (!isRetryable(next)) attempt.current = null;
      if (next === 'stale') await reload().catch(() => undefined);
      if (mountedRef.current) setFailure(next);
      return false;
    }
    attempt.current = null;
    markVacancyClosed(queryClient, subject.id);
    if (mountedRef.current) leaveVacancy();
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
    loading: listed.isPending,
    previewFailure,
    reloadPreview: () => listed.refetch(),
    draft,
    setDraft: (next: DeleteDraft) => {
      setFailure(null);
      setDraft(next);
    },
    blocker,
    failure,
    pending,
    submit,
  };
}
