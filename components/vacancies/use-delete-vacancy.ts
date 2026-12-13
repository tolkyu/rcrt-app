'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';
import {
  applyDeleted,
  classifyDeleteFailure,
  deleteVacancyRequest,
  fetchDeletePreview,
  isRetryable,
  type DeleteFailure,
} from '@/lib/vacancy-delete';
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

export function useDeleteVacancy(subject: DeleteSubject, onDone: () => void) {
  const t = useTranslations('vacancies.deleteDialog');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [draft, setDraft] = useState<DeleteDraft>(initialDraft);
  const [failure, setFailure] = useState<DeleteFailure | null>(null);
  const [pending, setPending] = useState(false);
  const attempt = useRef<Attempt | null>(null);
  const previewKey = queryKeys.vacancyDeletePreview(subject.id);
  const preview = useQuery({
    queryKey: previewKey,
    queryFn: ({ signal }) => fetchDeletePreview(subject.id, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const previewFailure = preview.error
    ? classifyDeleteFailure(preview.error)
    : null;
  const data = preview.data;
  const blocker = data ? blockerOf(data, draft) : null;

  const reload = async () => {
    attempt.current = null;
    setDraft(initialDraft());
    await queryClient.invalidateQueries({ queryKey: previewKey });
  };

  const run = async () => {
    if (!data) return;
    const body = toDeleteBody(data, draft);
    const signature = JSON.stringify(body);
    const key =
      attempt.current?.signature === signature
        ? attempt.current.key
        : crypto.randomUUID();
    attempt.current = { signature, key };
    try {
      await deleteVacancyRequest(subject.id, body, key);
      attempt.current = null;
      await applyDeleted(queryClient, subject).catch(() => undefined);
      toast.success(t('toast.done'), {
        description: t('toast.doneDescription', {
          number: subject.number,
          title: subject.title,
        }),
      });
      if (mountedRef.current) {
        onDone();
        router.replace('/vacancies');
        router.refresh();
      }
    } catch (error) {
      const next = classifyDeleteFailure(error);
      if (!isRetryable(next)) attempt.current = null;
      if (next === 'stale') await reload().catch(() => undefined);
      if (mountedRef.current) setFailure(next);
    }
  };

  const submit = () => {
    if (!data || blocker || previewFailure || !tryLock()) return;
    setPending(true);
    setFailure(null);
    run()
      .catch(() => undefined)
      .finally(() => {
        busyRef.current = false;
        if (mountedRef.current) setPending(false);
      });
  };

  return {
    preview: data,
    loading: preview.isPending,
    previewFailure,
    reloadPreview: () => preview.refetch(),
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
