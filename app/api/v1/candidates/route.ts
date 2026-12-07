import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { createCandidateSchema } from '@/lib/schemas/candidate-create';
import {
  candidateListQuerySchema,
  candidatePageSchema,
} from '@/lib/schemas/candidate';
import { defineRoute } from '@/server/http/route';
import { listCandidatePage } from '@/server/services/candidate';
import { createCandidate } from '@/server/services/candidate-create';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates',
    operationId: 'listCandidates',
    permission: 'candidate.read',
    summary:
      'List the candidates the caller may open, newest activity first, 50 per page; a field the caller may not see is omitted. Free-text search is `POST /candidates/search`',
    tags: ['Candidates'],
    query: candidateListQuerySchema,
    response: candidatePageSchema,
    errors: [404],
  },
  (ctx, { query }) => listCandidatePage(ctx, query),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates',
    operationId: 'createCandidate',
    permission: 'candidate.read',
    requireGrant: 'candidate.create',
    idempotent: true,
    summary:
      'Create a candidate in one vertical (CAND-01); Admin, Head Recruiter and Recruiter of the vertical. The caller is the sourcer and owner; an Admin names an active Recruiter or Head Recruiter of the vertical in `sourcerId` (D140), anyone else sending it gets a 400. 201 also for an idempotent replay; 404 for a vertical the caller cannot see; 403 without a create grant there; 409 `DUPLICATE_CANDIDATE` when a live candidate already holds the email, phone, Telegram or LinkedIn key (nothing is created and the body names no field), `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute',
    tags: ['Candidates'],
    body: createCandidateSchema,
    response: candidateCardSchema,
    successStatus: 201,
    errors: [403, 404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) => createCandidate(ctx, body, idempotencyKey),
);
