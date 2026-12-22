'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { apiRequest } from '@/lib/api-client';
import {
  classifyPipelineFailure,
  pipelineFailureKey,
  pipelineRequest,
  RETIRING_FAILURES,
} from '@/lib/application-pipeline';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { toast } from '@/lib/toast';

export interface UndoTarget {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  version: number;
}

export const UNDO_WINDOW_MS = 5_000;
const GRACE_MS = 2_000;
export const UNDO_VISIBLE_MS = UNDO_WINDOW_MS + GRACE_MS;

const toastId = (applicationId: string) => `undo:${applicationId}`;

/** The 5-second undo of a Team Lead decline (T07 → T29): one toast, one request per click, the same key on a retry of that click. */
export function useUndoReject() {
  const queryClient = useQueryClient();
  const t = useTranslations('applications.pipeline');
  const tStage = useTranslations('candidates.stages');

  const run = (target: UndoTarget, key: string) => {
    const id = toastId(target.applicationId);
    const refresh = () =>
      refreshApplicationCaches(
        queryClient,
        target.candidateId,
        target.vacancyId,
      );
    toast.info(t('undo.pending'), { id, duration: 10_000 });
    pipelineRequest(
      target.applicationId,
      'undo',
      { expectedVersion: target.version },
      key,
      () => true,
    ).then(
      (result) => {
        refresh();
        toast.success(t('undo.done'), {
          id,
          description: t('undo.doneDescription', {
            stage: tStage(result.stage),
          }),
        });
      },
      (error: unknown) => {
        const failure = classifyPipelineFailure(error);
        const retryable = failure === 'network' || failure === 'failed';
        if (!retryable || RETIRING_FAILURES.includes(failure)) refresh();
        toast.error(t(pipelineFailureKey(failure, true)), {
          id,
          duration: 8_000,
          ...(retryable
            ? {
                action: {
                  label: t('undo.retry'),
                  onAction: () => run(target, key),
                },
              }
            : {}),
        });
      },
    );
  };

  const undo = (target: UndoTarget) => run(target, crypto.randomUUID());

  const offer = (title: string, target: UndoTarget) => {
    toast.success(title, {
      id: toastId(target.applicationId),
      description: t('undo.toastDescription'),
      action: { label: t('undo.toastAction'), onAction: () => undo(target) },
      duration: UNDO_WINDOW_MS,
    });
    setTimeout(() => {
      handOver(target.applicationId);
    }, UNDO_WINDOW_MS + 500);
  };

  return { undo, offer };
}

/** Finishes the hand-over once the window ended; a failure is ignored because the nightly job does the same (ADR-024 §6). */
async function handOver(applicationId: string) {
  const { applicationSchema } = await import('@/lib/schemas/application');
  await apiRequest(
    `/applications/${encodeURIComponent(applicationId)}/handover`,
    { method: 'POST', schema: applicationSchema, background: true },
  ).catch(() => undefined);
}
