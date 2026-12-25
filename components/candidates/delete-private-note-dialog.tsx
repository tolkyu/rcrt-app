'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError } from '@/lib/api-client';
import {
  deletePrivateNote,
  privateNotesQuery,
} from '@/lib/queries/candidate-private-notes';
import type { PrivateNoteDto } from '@/lib/schemas/private-note';

export default function DeletePrivateNoteDialog({
  candidateId,
  note,
  onClose,
  onDeleted,
  onCloseAutoFocus,
}: {
  candidateId: string;
  note: PrivateNoteDto;
  onClose: () => void;
  onDeleted: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('candidates.notes');
  const client = useQueryClient();
  const options = privateNotesQuery(candidateId);
  const drop = () => {
    client.setQueryData(
      options.queryKey,
      (data) =>
        data && { items: data.items.filter((item) => item.id !== note.id) },
    );
    void client.invalidateQueries({ queryKey: options.queryKey });
    onDeleted();
  };
  const sending = useRef(false);
  const remove = useMutation({
    networkMode: 'always',
    mutationFn: () => deletePrivateNote(note.id, note.version),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: drop,
    onError: async (error) => {
      if (!(error instanceof ApiError) || error.code !== 'STALE_STATE') return;
      try {
        const list = await client.fetchQuery({ ...options, staleTime: 0 });
        if (!list.items.some((item) => item.id === note.id)) drop();
      } catch {
        return;
      }
    },
  });
  const conflict =
    remove.error instanceof ApiError && remove.error.code === 'STALE_STATE';
  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('deleteTitle')}
      description={t('deleteBody')}
      tone="destructive"
      confirmLabel={t('delete')}
      cancelLabel={t('cancel')}
      pending={remove.isPending}
      confirmBlocked={conflict}
      error={
        remove.isError ? t(conflict ? 'conflict' : 'deleteFailed') : undefined
      }
      onConfirm={() => {
        if (sending.current) return;
        sending.current = true;
        remove.mutate();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  );
}
