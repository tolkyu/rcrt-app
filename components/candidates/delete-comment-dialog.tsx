'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError } from '@/lib/api-client';
import {
  deleteCommentRequest,
  replaceComment,
  type CommentsData,
} from '@/lib/queries/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import type { CommentDto } from '@/lib/schemas/comment';

export default function DeleteCommentDialog({
  candidateId,
  applicationId,
  comment,
  onClose,
  onDeleted,
  onLost,
  onCloseAutoFocus,
}: {
  candidateId: string;
  applicationId: string;
  comment: CommentDto;
  onClose: () => void;
  onDeleted: () => void;
  onLost: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('candidates.comments');
  const client = useQueryClient();
  const queryKey = queryKeys.comments(applicationId);
  const settle = () => {
    void client.invalidateQueries({ queryKey });
    void client.invalidateQueries({
      queryKey: queryKeys.candidateHistoryAll(candidateId),
    });
    onDeleted();
  };
  const sending = useRef(false);
  const remove = useMutation({
    networkMode: 'always',
    mutationFn: () => deleteCommentRequest(comment.id, comment.version ?? 0),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: (deleted) => {
      client.setQueryData<CommentsData>(
        queryKey,
        (data) => data && replaceComment(data, deleted),
      );
      settle();
    },
    onError: async (error) => {
      if (!(error instanceof ApiError)) return;
      if (error.status === 404) {
        onLost();
        return;
      }
      if (error.code !== 'STALE_STATE') return;
      await client.refetchQueries({ queryKey });
      const fresh = client
        .getQueryData<CommentsData>(queryKey)
        ?.pages.flatMap((page) => page.items)
        .find((item) => item.id === comment.id);
      if (fresh?.deleted) settle();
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
