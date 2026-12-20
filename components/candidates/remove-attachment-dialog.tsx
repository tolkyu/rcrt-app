'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import {
  classifyAttachmentRemoveFailure,
  removeAttachmentRequest,
  type AttachmentRemoveFailure,
} from '@/lib/candidate-attachment';
import { queryKeys } from '@/lib/query-keys';
import { toast } from '@/lib/toast';

const isFinal = (failure: AttachmentRemoveFailure) =>
  failure === 'alreadyRemoved' || failure === 'forbidden' || failure === 'gone';

export interface RemoveAttachmentDialogProps {
  candidateId: string;
  file: { fileId: string; filename: string };
  onClose: () => void;
  onRemoved: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function RemoveAttachmentDialog({
  candidateId,
  file,
  onClose,
  onRemoved,
  onCloseAutoFocus,
}: RemoveAttachmentDialogProps) {
  const t = useTranslations('candidates.files.removeDialog');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AttachmentRemoveFailure | null>(null);
  const filesKey = queryKeys.candidateFiles(candidateId);
  const historyKey = [...queryKeys.candidate(candidateId), 'history'];

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const run = async () => {
    try {
      await queryClient.cancelQueries({ queryKey: filesKey });
      const files = await removeAttachmentRequest(candidateId, file.fileId);
      queryClient.setQueryData(filesKey, files);
    } catch (error) {
      const next = classifyAttachmentRemoveFailure(error);
      if (isFinal(next))
        queryClient
          .invalidateQueries({ queryKey: filesKey })
          .catch(() => undefined);
      if (mountedRef.current) setFailure(next);
      release();
      return;
    }
    queryClient
      .invalidateQueries({ queryKey: historyKey })
      .catch(() => undefined);
    if (mountedRef.current) {
      toast.success(t('done'));
      onRemoved();
    }
  };

  const submit = () => {
    if (!tryLock()) return;
    setPending(true);
    setFailure(null);
    run().catch(release);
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
      description={file.filename}
      clampDescription
      consequence={[t('consequence')]}
      confirmLabel={t('confirm')}
      cancelLabel={t('keep')}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={failure !== null && isFinal(failure)}
      onConfirm={submit}
    />
  );
}
