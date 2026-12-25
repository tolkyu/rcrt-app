import {
  commentIdParamsSchema,
  commentSchema,
  deleteVersionSchema,
  updateCommentSchema,
} from '@/lib/schemas/comment';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { deleteComment, updateComment } from '@/server/services/comment';

export const dynamic = 'force-dynamic';
export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/comments/{commentId}',
    operationId: 'updateComment',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Change the text of the caller’s own comment (CAND-04, D228): the old text stays in a purgeable revision, unchanged text and mentions write nothing. `mentionIds`, when sent, is the full new set, also when the text is unchanged: kept mentions are not checked again, new ones must be readers (400 `body.mentionIds` `not_reader` or `too_many`), dropped ones are removed. 403 for another author, 404 for a comment the caller cannot see, 409 `STALE_STATE` for a stale version or a deleted comment; 429 `RATE_LIMITED`',
    tags: ['Comments'],
    params: commentIdParamsSchema,
    body: updateCommentSchema,
    response: commentSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) => updateComment(ctx, params.commentId, body),
);

export const DELETE = defineRoute(
  {
    method: 'DELETE',
    path: '/comments/{commentId}',
    operationId: 'deleteComment',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Soft-delete a comment (CAND-04): the author, the Head Recruiter of the vertical or an Admin. Answers with the marker. 403 for anyone else who sees the comment, 404 for a comment the caller cannot see, 409 `STALE_STATE` for a stale version or an already deleted comment; 429 `RATE_LIMITED`',
    tags: ['Comments'],
    params: commentIdParamsSchema,
    query: deleteVersionSchema,
    response: commentSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, query }) =>
    deleteComment(ctx, params.commentId, query.expectedVersion),
);
