import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import { mergeCandidatesSchema } from '@/lib/schemas/candidate-merge';
import { defineRoute } from '@/server/http/route';
import { mergeCandidates } from '@/server/services/candidate-merge';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/{candidateId}/merge',
    operationId: 'mergeCandidates',
    permission: 'candidate.read',
    idempotent: true,
    summary:
      'Merge the path candidate (B, the duplicate) into `intoCandidateId` (A, the earlier-created record that stays), CAND-02, D143, D156: Admin at aal2 and Head Recruiter of the vertical. Admin at aal1 answers 401 `MFA_REQUIRED`; every other role with candidate access answers 403, a role without it and any record the caller may not open (either one, or one already merged or deleted) answers 404. `expectedVersion` is the version of B and `intoExpectedVersion` the version of A: either one stale answers 409 `STALE_STATE` and nothing changes. The same id twice answers 400 `MERGE_SAME_CANDIDATE`; a target created after B (a tie on `created_at` goes to the lower id) answers 400 `MERGE_TARGET_NOT_OLDER`, the server never swaps the two; records of different verticals answer 409 `MERGE_CROSS_VERTICAL` (transfer first, D143); an active application of B and one of A in the same position group answer 409 `MERGE_ACTIVE_SAME_GROUP`. On success A keeps sourcer, owner and profile fields; B becomes soft-deleted with `merged_into_id = A` (its dedupe keys are freed and its card answers 404); every application and CV or attachment of B moves to A, CV and attachment versions of both are renumbered by upload date, vacancy stage counters do not change. A and B each get a `candidate.merged` event and an audit row; the mandatory multi-line `reason` is kept only in the purgeable side row of the B event, the audit row and the merged record. The response is the card of A. Repeating the request with the same `Idempotency-Key` and body within 24 hours merges nothing and writes nothing (D162): the current rights of the caller are checked again (403 without the merge right) and the current card of A comes back, or 404 when A is merged away or deleted; the same key with another body answers 409 `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: mergeCandidatesSchema,
    response: candidateCardSchema,
    errors: [400, 401, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    mergeCandidates(ctx, params.candidateId, body, idempotencyKey),
);
