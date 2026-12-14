import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import {
  candidateDeletedSchema,
  deleteCandidateSchema,
} from '@/lib/schemas/candidate-delete';
import { defineRoute } from '@/server/http/route';
import { deleteCandidate } from '@/server/services/candidate-delete';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/{candidateId}/delete',
    operationId: 'deleteCandidate',
    permission: 'candidate.read',
    idempotent: true,
    summary:
      'Soft-delete a candidate (D65, D158): Admin at aal2 and Head Recruiter of the vertical. Admin at aal1 answers 401 `MFA_REQUIRED`; every other role with candidate access answers 403; a role without it and a record the caller may not open (other vertical, unknown, merged or already deleted) answers 404. A stale `expectedVersion` answers 409 `STALE_STATE`; any active application answers 409 `CANDIDATE_HAS_ACTIVE_APPLICATIONS` (close it first), checked under the candidate lock. Afterwards the card, list, search, history, files and photo of the candidate answer 404, the dedupe keys are free, closed applications keep their stage counters, and `candidate.deleted` plus one audit row are written. The mandatory multi-line `reason` is kept only in the purgeable side row of the event, the audit row and the deleted record. A repeat with the same `Idempotency-Key` and body within 24 hours writes nothing, checks the current session and rights again and answers 200; the same key with another body answers 409 `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: deleteCandidateSchema,
    response: candidateDeletedSchema,
    errors: [400, 401, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    deleteCandidate(ctx, params.candidateId, body, idempotencyKey),
);
