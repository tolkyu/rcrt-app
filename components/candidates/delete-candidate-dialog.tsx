'use client';

import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { closeDeletedCandidateRead } from '@/components/candidates/use-candidate-card-access';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import {
  classifyCandidateDeleteFailure,
  deleteCandidateRequest,
  dropDeletedCandidate,
  isRetryableCandidateDelete,
  type CandidateDeleteFailure,
} from '@/lib/candidate-delete';
import { isSessionLoss } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { isSameActor } from '@/lib/same-actor';
import type { Me } from '@/lib/schemas/me';
import {
  CANDIDATE_DELETE_REASON_MAX,
  type DeleteCandidateInput,
} from '@/lib/schemas/candidate-delete';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';

const changesCard = (failure: CandidateDeleteFailure) =>
  failure === 'blocked' ||
  failure === 'stale' ||
  failure === 'forbidden' ||
  failure === 'gone';

export interface DeleteCandidateDialogProps {
  candidate: { id: string; fullName: string; version: number };
  onClose: () => void;
  onDeleted: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function DeleteCandidateDialog({
  candidate,
  onClose,
  onDeleted,
  onCloseAutoFocus,
}: DeleteCandidateDialogProps) {
  const t = useTranslations('candidates.delete');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [failure, setFailure] = useState<CandidateDeleteFailure | null>(null);
  const attempt = useRef<{ body: DeleteCandidateInput; key: string } | null>(
    null,
  );
  const cardKey = queryKeys.candidate(candidate.id);

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const run = async (reason: string) => {
    const frozen =
      attempt.current?.body.reason === reason
        ? attempt.current
        : {
            body: { expectedVersion: candidate.version, reason },
            key: crypto.randomUUID(),
          };
    attempt.current = frozen;
    const actorId = queryClient.getQueryData<Me>(queryKeys.me())?.user.id;
    try {
      await queryClient.cancelQueries({ queryKey: cardKey });
      await deleteCandidateRequest(candidate.id, frozen.body, frozen.key);
    } catch (error) {
      const next = classifyCandidateDeleteFailure(error);
      if (!isRetryableCandidateDelete(next)) attempt.current = null;
      if (isSessionLoss(error) || changesCard(next))
        queryClient
          .invalidateQueries({ queryKey: cardKey })
          .catch(() => undefined);
      if (
        mountedRef.current &&
        !takeRefused(refusedTexts(error, frozen.body).reason, setRefused)
      )
        setFailure(next);
      release();
      return;
    }
    attempt.current = null;
    const mounted = mountedRef.current;
    if (mounted) onDeleted();
    closeDeletedCandidateRead(queryClient, candidate.id);
    dropDeletedCandidate(queryClient, candidate.id);
    if (mounted || (actorId && (await isSameActor(actorId))))
      toast.success(t('done'));
  };

  const submit = (reason: string) => {
    if (!tryLock()) return;
    setPending(true);
    setFailure(null);
    run(reason).catch(release);
  };

  return (
    <ConfirmDialog
      open
      tone="destructive"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={[t('irreversible'), t('keysFreed')]}
      reason={{
        label: t('reason'),
        maxLength: CANDIDATE_DELETE_REASON_MAX,
        countLength: serverTextLength,
        refused,
      }}
      confirmLabel={t('confirm')}
      cancelLabel={t('keep')}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={
        failure === 'blocked' || failure === 'forbidden' || failure === 'gone'
      }
      onConfirm={submit}
    />
  );
}
