'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import {
  COMMENT_BODY_MAX,
  COMMENT_ERRORS,
  COMMENT_MENTION_MAX,
} from '@/lib/comment-options';
import { restoreDraft, textProblem } from '@/lib/comment-view';
import { refusedTexts } from '@/lib/reason-refusals';
import {
  postComment,
  type CommentsData,
} from '@/lib/queries/candidate-comments';
import {
  appendPicks,
  presentMentions,
  uniqueMentions,
  type MentionPick,
} from '@/lib/mention-text';
import { queryKeys } from '@/lib/query-keys';
import type { CommentDto } from '@/lib/schemas/comment';
import type { ComposerProblem } from './candidate-comment-composer';

export interface CommentEntry {
  readonly draft: string;
  readonly picks: readonly MentionPick[];
  readonly problem: ComposerProblem | null;
  readonly pending: {
    readonly body: string;
    readonly at: string;
    readonly after: string;
    readonly mentions: readonly MentionPick[];
  } | null;
}

const EMPTY: CommentEntry = {
  draft: '',
  picks: [],
  problem: null,
  pending: null,
};

export function mentionProblem(
  error: unknown,
): 'mention_refused' | 'mention_limit' | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null;
  const code = error.fieldErrors.find(
    (field) => field.path === 'body.mentionIds',
  )?.code;
  if (code === COMMENT_ERRORS.mentionNotReader) return 'mention_refused';
  return code === COMMENT_ERRORS.mentionsTooMany ? 'mention_limit' : null;
}

const withNewest = (data: CommentsData, added: CommentDto): CommentsData => ({
  ...data,
  pages: data.pages.map((page, index) =>
    index === 0
      ? {
          ...page,
          items: [added, ...page.items.filter((item) => item.id !== added.id)],
        }
      : page,
  ),
});

export function useSendComment(candidateId: string, enabled: () => boolean) {
  const client = useQueryClient();
  const [entries, setEntries] = useState<Record<string, CommentEntry>>({});
  const locks = useRef(new Set<string>());
  const keys = useRef(new Map<string, ReturnType<typeof createAttemptKeys>>());

  const patch = (
    applicationId: string,
    change: (entry: CommentEntry) => CommentEntry,
  ) =>
    setEntries((all) => ({
      ...all,
      [applicationId]: change(all[applicationId] ?? EMPTY),
    }));

  const refreshHistory = () =>
    client.invalidateQueries({
      queryKey: queryKeys.candidateHistoryAll(candidateId),
    });

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({
      applicationId,
      body,
      mentionIds,
      key,
    }: {
      applicationId: string;
      body: string;
      picks: readonly MentionPick[];
      mentionIds: readonly string[];
      key: string;
    }) => postComment(applicationId, body, mentionIds, key),
    onSuccess: (added, { applicationId }) => {
      const queryKey = queryKeys.comments(applicationId);
      client.setQueryData<CommentsData>(
        queryKey,
        (data) => data && withNewest(data, added),
      );
      locks.current.delete(applicationId);
      keys.current.delete(applicationId);
      patch(applicationId, (entry) => ({ ...entry, pending: null }));
      void client.invalidateQueries({ queryKey });
      void refreshHistory();
    },
    onError: (error, { applicationId, body, picks }) => {
      locks.current.delete(applicationId);
      const lost = error instanceof ApiError && error.status === 404;
      patch(applicationId, (entry) =>
        lost
          ? EMPTY
          : {
              draft: restoreDraft(body, entry.draft),
              picks: appendPicks(picks, body, entry.picks, entry.draft),
              problem:
                mentionProblem(error) ??
                (refusedTexts(error, { body }).body === undefined
                  ? 'failed'
                  : 'chars'),
              pending: null,
            },
      );
      if (mentionProblem(error) === 'mention_refused')
        void client.invalidateQueries({
          queryKey: queryKeys.mentionableAll(applicationId),
        });
      void client.invalidateQueries({
        queryKey: queryKeys.comments(applicationId),
      });
      if (lost)
        void client.invalidateQueries({
          queryKey: queryKeys.candidate(candidateId),
          exact: true,
        });
    },
  });

  return {
    entry: (applicationId: string) => entries[applicationId] ?? EMPTY,
    change: (
      applicationId: string,
      draft: string,
      picks: readonly MentionPick[],
    ) =>
      patch(applicationId, (entry) => ({
        ...entry,
        draft,
        picks,
        problem: null,
      })),
    clear: (applicationId: string) => {
      keys.current.delete(applicationId);
      patch(applicationId, () => EMPTY);
    },
    send: (applicationId: string) => {
      if (locks.current.has(applicationId) || !enabled()) return;
      const { draft, picks } = entries[applicationId] ?? EMPTY;
      const mentions = uniqueMentions(presentMentions(draft, picks));
      const mentionIds = mentions.map((pick) => pick.userId);
      const problem =
        textProblem(draft, COMMENT_BODY_MAX) ??
        (mentionIds.length > COMMENT_MENTION_MAX ? 'mention_limit' : null);
      if (problem) {
        patch(applicationId, (entry) => ({ ...entry, problem }));
        return;
      }
      locks.current.add(applicationId);
      let attempts = keys.current.get(applicationId);
      if (!attempts) {
        attempts = createAttemptKeys();
        keys.current.set(applicationId, attempts);
      }
      const after =
        client.getQueryData<CommentsData>(queryKeys.comments(applicationId))
          ?.pages[0]?.items[0]?.createdAt ?? '';
      patch(applicationId, () => ({
        draft: '',
        picks: [],
        problem: null,
        pending: {
          body: draft,
          at: new Date().toISOString(),
          after,
          mentions,
        },
      }));
      mutation.mutate({
        applicationId,
        body: draft,
        picks,
        mentionIds,
        key: attempts.keyFor({ body: draft, mentionIds }),
      });
    },
  };
}
