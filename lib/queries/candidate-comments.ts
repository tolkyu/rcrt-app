import { infiniteQueryOptions, type InfiniteData } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { CommentPage } from '@/lib/schemas/comment';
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

export const postComment = (applicationId: string, body: string, key: string) =>
  apiRequest(commentsPath(applicationId), {
    method: 'POST',
    body: { body },
    headers: { 'Idempotency-Key': key },
    schema: async () => (await import('@/lib/schemas/comment')).commentSchema,
  });
