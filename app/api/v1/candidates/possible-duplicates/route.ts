import {
  possibleDuplicatesQuerySchema,
  possibleDuplicatesSchema,
} from '@/lib/schemas/candidate-possible-duplicate';
import { defineRoute } from '@/server/http/route';
import { lookupPossibleDuplicates } from '@/server/services/candidate-possible-duplicate';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/possible-duplicates',
    operationId: 'lookupPossibleDuplicates',
    permission: 'candidate.read',
    requireGrant: 'candidate.create',
    summary:
      'Possible duplicates of a draft or of the candidate being edited (CAND-02-2, D143), meant for the submit step; saving stays allowed. A match needs name trigram similarity of at least 0.6 and at least one partial key: the last 7 digits of the phone, the email local part, or a LinkedIn slug with similarity of at least 0.6. A candidate holding the same exact phone, email, Telegram or LinkedIn key is left out of items; for a draft (no candidateId) it comes back as `exact` with the same neutral VISIBLE or HIDDEN answer create gives with 409, and items is empty, so the exact refusal always comes before the panel (CAND-02-2). Only candidates the caller may read, and whose contacts the caller may read, are listed: any other match is omitted, so «no match» and «hidden match» are the same empty answer. At most 5 items, best name match first; contacts are never returned. The caller needs a create grant (403 otherwise); 429 `RATE_LIMITED` after 60 lookups per user per minute',
    tags: ['Candidates'],
    body: possibleDuplicatesQuerySchema,
    response: possibleDuplicatesSchema,
    errors: [403, 404, 429],
  },
  (ctx, { body }) => lookupPossibleDuplicates(ctx, body),
);
