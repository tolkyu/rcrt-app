import { applicationIdParamsSchema } from '@/lib/schemas/application';
import {
  commentPageQuerySchema,
  commentPageSchema,
  commentSchema,
  createCommentSchema,
} from '@/lib/schemas/comment';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { createComment, listComments } from '@/server/services/comment';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/comments',
    operationId: 'listComments',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Comments of one application, newest first, 30 per page with a signed cursor bound to the application (CAND-04, D225, D227, D235). A deleted comment is a marker without text or mentions. A Team Lead who reads a closed application only through that role gets the comments and texts as they were at the close, plus his own. `version` is sent only with `canEdit` or `canDelete`. `closedNotice` is true for a closed application that reached the Team Lead, only for a reader who is not cut. 404 for Finance and for an application the caller cannot read',
    tags: ['Comments'],
    params: applicationIdParamsSchema,
    query: commentPageQuerySchema,
    response: commentPageSchema,
    errors: [404],
  },
  (ctx, { params, query }) =>
    listComments(ctx, params.applicationId, query.cursor),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/comments',
    operationId: 'createComment',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    idempotent: true,
    successStatus: 201,
    summary:
      'Add a comment of 1 to 2000 characters to an application the caller can read, a closed one included (CAND-04, D178). `mentionIds` names at most 10 people from `/mentionable`, checked again on the server: 400 `body.mentionIds` `not_reader` or `too_many`, and nothing is saved. 404 for Finance and for an application the caller cannot read; 409 `STALE_STATE`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute. An idempotent replay answers with the stored comment',
    tags: ['Comments'],
    params: applicationIdParamsSchema,
    body: createCommentSchema,
    response: commentSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    createComment(ctx, params.applicationId, body, idempotencyKey),
);
