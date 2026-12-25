import { deleteVersionSchema } from '@/lib/schemas/comment';
import {
  privateNoteIdParamsSchema,
  privateNoteSchema,
  updatePrivateNoteSchema,
} from '@/lib/schemas/private-note';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import {
  deletePrivateNote,
  updatePrivateNote,
} from '@/server/services/private-note';

export const dynamic = 'force-dynamic';
export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/private-notes/{noteId}',
    operationId: 'updatePrivateNote',
    permission: 'candidate.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'candidate.read'),
    summary:
      'Change the text of the caller’s own private note (CAND-07); the old text is not kept, an unchanged text writes nothing. 404 for another author’s note, Admin included, or a candidate the caller cannot open; 409 `STALE_STATE` for a stale version or a deleted note; 429 `RATE_LIMITED`',
    tags: ['Notes'],
    params: privateNoteIdParamsSchema,
    body: updatePrivateNoteSchema,
    response: privateNoteSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params, body }) => updatePrivateNote(ctx, params.noteId, body),
);

export const DELETE = defineRoute(
  {
    method: 'DELETE',
    path: '/private-notes/{noteId}',
    operationId: 'deletePrivateNote',
    permission: 'candidate.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'candidate.read'),
    summary:
      'Soft-delete the caller’s own private note (CAND-07) and answer with it. 404 for another author’s note, Admin included, or a candidate the caller cannot open; 409 `STALE_STATE` for a stale version or an already deleted note; 429 `RATE_LIMITED`',
    tags: ['Notes'],
    params: privateNoteIdParamsSchema,
    query: deleteVersionSchema,
    response: privateNoteSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params, query }) =>
    deletePrivateNote(ctx, params.noteId, query.expectedVersion),
);
