import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  type InfiniteData,
} from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { CommentDto, CommentPage } from '@/lib/schemas/comment';
import { retryServerErrors } from './vacancy-detail';

export type CommentsData = InfiniteData<CommentPage, string | null>;

const commentsPath = (applicationId: string) =>
  `/applications/${encodeURIComponent(applicationId)}/comments`;

export const commentsQuery = (applicationId: string) =>
  infiniteQueryOptions<
    CommentPage,
    Error,
    CommentsData,
    ReturnType<typeof queryKeys.comments>,
    string | null
  >({
    queryKey: queryKeys.comments(applicationId),
    initialPageParam: null,
    retry: retryServerErrors,
    gcTime: 0,
    getNextPageParam: (page) => page.nextCursor,
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        `${commentsPath(applicationId)}${pageParam === null ? '' : `?${new URLSearchParams({ cursor: pageParam })}`}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/comment')).commentPageSchema,
          signal,
          background: true,
        },
      ),
  });

const commentSchemaLoader = async () =>
  (await import('@/lib/schemas/comment')).commentSchema;

const commentPath = (commentId: string) =>
  `/comments/${encodeURIComponent(commentId)}`;

export const postComment = (
  applicationId: string,
  body: string,
  mentionIds: readonly string[],
  key: string,
) =>
  apiRequest(commentsPath(applicationId), {
    method: 'POST',
    body: { body, ...(mentionIds.length ? { mentionIds } : {}) },
    headers: { 'Idempotency-Key': key },
    schema: commentSchemaLoader,
  });

export const patchComment = (
  commentId: string,
  input: {
    readonly expectedVersion: number;
    readonly body: string;
    readonly mentionIds?: readonly string[];
  },
) =>
  apiRequest(commentPath(commentId), {
    method: 'PATCH',
    body: input,
    schema: commentSchemaLoader,
  });

export const deleteCommentRequest = (
  commentId: string,
  expectedVersion: number,
) =>
  apiRequest(`${commentPath(commentId)}?expectedVersion=${expectedVersion}`, {
    method: 'DELETE',
    schema: commentSchemaLoader,
  });

export const mentionableQuery = (applicationId: string, query: string) =>
  queryOptions({
    queryKey: queryKeys.mentionable(applicationId, query),
    retry: retryServerErrors,
    gcTime: 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/mentionable${query ? `?${new URLSearchParams({ q: query })}` : ''}`,
        {
          schema: async () =>
            (await import('@/lib/schemas/comment')).mentionableSchema,
          signal,
        },
      ),
  });

export const replaceComment = (
  data: CommentsData,
  changed: CommentDto,
): CommentsData => ({
  ...data,
  pages: data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => (item.id === changed.id ? changed : item)),
  })),
});
