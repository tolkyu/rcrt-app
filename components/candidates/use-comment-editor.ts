'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { COMMENT_BODY_MAX, COMMENT_MENTION_MAX } from '@/lib/comment-options';
import { textProblem } from '@/lib/comment-view';
import { refusedTexts } from '@/lib/reason-refusals';
import {
  mentionIdsOf,
  picksOfStored,
  type MentionPick,
} from '@/lib/mention-text';
import {
  patchComment,
  replaceComment,
  type CommentsData,
} from '@/lib/queries/candidate-comments';
import { queryKeys } from '@/lib/query-keys';
import { normalizeReason } from '@/lib/reason-text';
import type { CommentDto } from '@/lib/schemas/comment';
import type { EditFocus, EditProblem } from './candidate-comment-edit-form';
import { mentionProblem } from './use-send-comment';

export interface EditDraft {
  readonly comment: CommentDto;
  readonly value: string;
  readonly picks: readonly MentionPick[];
  readonly problem: EditProblem | null;
  readonly saving: boolean;
}

function mentionIdsFor(draft: Pick<EditDraft, 'comment' | 'value' | 'picks'>) {
  const stored = draft.comment.mentions;
  const body = draft.comment.body ?? '';
  const tracked = new Set(mentionIdsOf(body, picksOfStored(body, stored)));
  const untracked = stored
    .map((mention) => mention.userId)
    .filter((userId) => !tracked.has(userId));
  return [
    ...new Set([...untracked, ...mentionIdsOf(draft.value, draft.picks)]),
  ];
}

const sameIds = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id) => right.includes(id));

const changesMentions = (draft: EditDraft) =>
  !sameIds(
    mentionIdsFor(draft),
    draft.comment.mentions.map((mention) => mention.userId),
  );

export const isDirty = (draft: EditDraft) =>
  draft.saving ||
  normalizeReason(draft.value) !== (draft.comment.body ?? '') ||
  changesMentions(draft);

export function useCommentEditor(candidateId: string, enabled: () => boolean) {
  const client = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, EditDraft>>({});
  const [gone, setGone] = useState<Record<string, string>>({});
  const sessions = useRef(new Map<string, number>());
  const locks = useRef(new Set<string>());
  const focusOnOpen = useRef(new Map<string, EditFocus>());

  const bump = (applicationId: string) => {
    const next = (sessions.current.get(applicationId) ?? 0) + 1;
    sessions.current.set(applicationId, next);
    locks.current.delete(applicationId);
    return next;
  };
  const put = (applicationId: string, draft: EditDraft | null) =>
    setDrafts((all) => {
      const rest = { ...all };
      if (draft) rest[applicationId] = draft;
      else delete rest[applicationId];
      return rest;
    });
  const drop = (applicationId: string) => {
    bump(applicationId);
    put(applicationId, null);
  };

  const refresh = (applicationId: string) => {
    void client.invalidateQueries({
      queryKey: queryKeys.comments(applicationId),
    });
    void client.invalidateQueries({
      queryKey: queryKeys.candidateHistoryAll(candidateId),
    });
  };

  const stored = (applicationId: string, commentId: string) =>
    client
      .getQueryData<CommentsData>(queryKeys.comments(applicationId))
      ?.pages.flatMap((page) => page.items)
      .find((item) => item.id === commentId);

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({
      draft,
    }: {
      applicationId: string;
      draft: EditDraft;
      session: number;
    }) =>
      patchComment(draft.comment.id, {
        expectedVersion: draft.comment.version ?? 0,
        body: draft.value,
        ...(changesMentions(draft) && { mentionIds: mentionIdsFor(draft) }),
      }),
    onSuccess: (saved, { applicationId, session }) => {
      client.setQueryData<CommentsData>(
        queryKeys.comments(applicationId),
        (data) => data && replaceComment(data, saved),
      );
      refresh(applicationId);
      if (session !== sessions.current.get(applicationId)) return;
      drop(applicationId);
    },
    onError: async (error, { applicationId, draft, session }) => {
      const current = () => session === sessions.current.get(applicationId);
      const status = error instanceof ApiError ? error.status : null;
      if (status === 404) {
        if (current()) drop(applicationId);
        refresh(applicationId);
        void client.invalidateQueries({
          queryKey: queryKeys.candidate(candidateId),
          exact: true,
        });
        return;
      }
      const stale = error instanceof ApiError && error.code === 'STALE_STATE';
      const refused = mentionProblem(error);
      if (refused === 'mention_refused')
        void client.invalidateQueries({
          queryKey: queryKeys.mentionableAll(applicationId),
        });
      let fresh: CommentDto | undefined;
      if (stale) {
        await client.refetchQueries({
          queryKey: queryKeys.comments(applicationId),
        });
        fresh = stored(applicationId, draft.comment.id);
      } else refresh(applicationId);
      if (!current()) return;
      locks.current.delete(applicationId);
      if (fresh?.deleted) {
        drop(applicationId);
        setGone((all) => ({ ...all, [applicationId]: draft.comment.id }));
        return;
      }
      if (
        fresh &&
        fresh.body === normalizeReason(draft.value) &&
        sameIds(
          fresh.mentions.map((mention) => mention.userId),
          mentionIdsFor(draft),
        )
      ) {
        drop(applicationId);
        return;
      }
      focusOnOpen.current.set(applicationId, 'return');
      put(applicationId, {
        ...draft,
        saving: false,
        problem: stale
          ? 'conflict'
          : (refused ??
            (refusedTexts(error, { body: draft.value }).body === undefined
              ? 'failed'
              : 'chars')),
      });
    },
  });

  return {
    draft: (applicationId: string): EditDraft | null =>
      drafts[applicationId] ?? null,
    gone: (applicationId: string): string | null => gone[applicationId] ?? null,
    takeFocus: (applicationId: string): EditFocus => {
      const wanted = focusOnOpen.current.get(applicationId) ?? null;
      focusOnOpen.current.delete(applicationId);
      return wanted;
    },
    open: (applicationId: string, comment: CommentDto) => {
      const draft = drafts[applicationId];
      if (draft && isDirty(draft)) return;
      bump(applicationId);
      focusOnOpen.current.set(applicationId, 'open');
      setGone((all) => {
        const rest = { ...all };
        delete rest[applicationId];
        return rest;
      });
      put(applicationId, {
        comment,
        value: comment.body ?? '',
        picks: picksOfStored(comment.body ?? '', comment.mentions),
        problem: null,
        saving: false,
      });
    },
    close: drop,
    clear: (applicationId: string) => {
      drop(applicationId);
      setGone((all) => {
        const rest = { ...all };
        delete rest[applicationId];
        return rest;
      });
    },
    removed: (applicationId: string, commentId: string) => {
      drop(applicationId);
      setGone((all) => ({ ...all, [applicationId]: commentId }));
    },
    change: (
      applicationId: string,
      value: string,
      picks: readonly MentionPick[],
    ) => {
      const draft = drafts[applicationId];
      if (!draft || locks.current.has(applicationId)) return;
      put(applicationId, {
        ...draft,
        value,
        picks,
        problem: draft.problem === 'conflict' ? 'conflict' : null,
      });
    },
    save: (applicationId: string): 'saving' | 'closed' | 'kept' => {
      const draft = drafts[applicationId];
      if (!draft || locks.current.has(applicationId) || !enabled())
        return 'kept';
      const problem =
        textProblem(draft.value, COMMENT_BODY_MAX) ??
        (mentionIdsFor(draft).length > COMMENT_MENTION_MAX
          ? 'mention_limit'
          : null);
      if (problem) {
        put(applicationId, { ...draft, problem });
        return 'kept';
      }
      if (!isDirty(draft)) {
        drop(applicationId);
        return 'closed';
      }
      const session = bump(applicationId);
      locks.current.add(applicationId);
      const saving = { ...draft, problem: null, saving: true };
      put(applicationId, saving);
      mutation.mutate({ applicationId, draft: saving, session });
      return 'saving';
    },
  };
}
