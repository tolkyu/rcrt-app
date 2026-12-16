import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import { candidateTransferOptionsSchema } from '@/lib/schemas/candidate-transfer';
import { defineRoute } from '@/server/http/route';
import { readCandidateTransferOptions } from '@/server/services/candidate-transfer';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}/transfer-options',
    operationId: 'getCandidateTransferOptions',
    permission: 'candidate.read',
    summary:
      'Target verticals of a transfer (every vertical but the current one), each with the id and name of its active Recruiters and Head Recruiters (CAND-06, SEC-ADR-021 N-11). Same access as the transfer itself: Admin at aal1 answers 401 `MFA_REQUIRED`, a role without the transfer right 403, a candidate the caller may not open 404',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    response: candidateTransferOptionsSchema,
    errors: [401, 403, 404],
  },
  (ctx, { params }) => readCandidateTransferOptions(ctx, params.candidateId),
);
