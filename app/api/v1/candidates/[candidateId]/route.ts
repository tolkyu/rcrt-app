import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import { updateCandidateSchema } from '@/lib/schemas/candidate-edit';
import { defineRoute } from '@/server/http/route';
import { getCandidateCard } from '@/server/services/candidate-card';
import { updateCandidate } from '@/server/services/candidate-edit';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}',
    operationId: 'getCandidate',
    permission: 'candidate.read',
    summary:
      'Read the candidate card with the applications the caller may open. An id the caller may not open, or an unknown, malformed, deleted or merged one, is the same 404. Contacts, status and the former-employee flag are omitted for callers without that scope',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    response: candidateCardSchema,
    errors: [404],
  },
  (ctx, { params }) => getCandidateCard(ctx, params.candidateId),
);

export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/candidates/{candidateId}',
    operationId: 'updateCandidate',
    permission: 'candidate.read',
    requireGrant: 'candidate.update',
    summary:
      'Edit the profile (CAND-01): Admin, Head Recruiter of the vertical and the Recruiter who sourced or owns the candidate; 403 for a caller without an edit grant, 404 for a candidate the caller may not open. `expectedVersion` is the card `version`: a different current version answers 409 `STALE_STATE` and saves nothing. A body equal to the stored values answers 200 with no version bump, history or audit row; a change bumps the version by 1, writes `candidate.updated` with the changed field names only and an audit row with the before/after values, and leaves `lastActivityAt` alone. A changed email, phone, Telegram or LinkedIn held by another live candidate answers 409 `DUPLICATE_CANDIDATE` exactly as on create (`details.match` `VISIBLE` with `candidateId`, or `HIDDEN`, never naming a field) and counts toward the 20 hidden answers per Kyiv day; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: updateCandidateSchema,
    response: candidateCardSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body }) => updateCandidate(ctx, params.candidateId, body),
);
