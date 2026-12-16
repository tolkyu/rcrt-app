import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import {
  candidateTransferredSchema,
  transferCandidateSchema,
} from '@/lib/schemas/candidate-transfer';
import { defineRoute } from '@/server/http/route';
import { transferCandidate } from '@/server/services/candidate-transfer';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/{candidateId}/transfer',
    operationId: 'transferCandidate',
    permission: 'candidate.read',
    idempotent: true,
    summary:
      'Move a candidate to another vertical (CAND-06, D50, D144): Admin at aal2, Head Recruiter of the current vertical, and Head HR of the current vertical when the candidate reached Polygraph there. Admin at aal1 answers 401 `MFA_REQUIRED`; every other role with candidate access (Recruiter, HR, Team Lead) answers 403; a role without it and a record the caller may not open (other vertical, a Head HR before Polygraph, unknown, merged or deleted) answers 404. The sourcer stays; the new owner must be an active Recruiter or Head Recruiter of the target vertical (400 `OWNER_NOT_ELIGIBLE`); a target equal to the current vertical answers 400. A stale `expectedVersion` answers 409 `STALE_STATE`; any active application answers 409 `CANDIDATE_HAS_ACTIVE_APPLICATIONS`, checked under the candidate lock. One transaction writes the vertical and owner change (version +1), one `candidate_vertical_transfer` row, the `candidate.vertical_transferred` event stamped with the target vertical and one audit row. The mandatory multi-line `reason` is kept only in the purgeable side row of the event and in the audit row. Afterwards the old vertical roles get 404 on the card; files, search columns and tags are unchanged. A repeat with the same `Idempotency-Key` and body within 24 hours writes nothing, checks the current session and rights again and answers 200; the same key with another body answers 409 `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: transferCandidateSchema,
    response: candidateTransferredSchema,
    errors: [400, 401, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    transferCandidate(ctx, params.candidateId, body, idempotencyKey),
);
