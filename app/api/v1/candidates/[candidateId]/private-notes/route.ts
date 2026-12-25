import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import {
  createPrivateNoteSchema,
  privateNoteListSchema,
  privateNoteSchema,
} from '@/lib/schemas/private-note';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import {
  createPrivateNote,
  listPrivateNotes,
} from '@/server/services/private-note';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}/private-notes',
    operationId: 'listPrivateNotes',
    permission: 'candidate.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'candidate.read'),
    summary:
      'The caller’s own private notes on a candidate, newest first, at most 50 (CAND-07, D56, D192). Nobody sees another author’s notes, Admin included. 404 for Finance and for a candidate the caller cannot open',
    tags: ['Notes'],
    params: candidateIdParamsSchema,
    response: privateNoteListSchema,
    errors: [404],
  },
  (ctx, { params }) => listPrivateNotes(ctx, params.candidateId),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/{candidateId}/private-notes',
    operationId: 'createPrivateNote',
    permission: 'candidate.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'candidate.read'),
    idempotent: true,
    successStatus: 201,
    summary:
      'Add a private note of 1 to 2000 characters, visible to its author only (CAND-07). 404 for Finance and for a candidate the caller cannot open; 409 `PRIVATE_NOTE_LIMIT` at 50 notes of the caller on the candidate, `IDEMPOTENCY_KEY_REUSED`, `STALE_STATE` for a replay of a note deleted since; 429 `RATE_LIMITED`',
    tags: ['Notes'],
    params: candidateIdParamsSchema,
    body: createPrivateNoteSchema,
    response: privateNoteSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    createPrivateNote(ctx, params.candidateId, body, idempotencyKey),
);
