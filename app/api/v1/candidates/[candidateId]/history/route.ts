import {
  candidateHistoryPageSchema,
  candidateHistoryQuerySchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import { defineRoute } from '@/server/http/route';
import { getCandidateHistory } from '@/server/services/candidate-card';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}/history',
    operationId: 'getCandidateHistory',
    permission: 'candidate.read',
    summary:
      'Card timeline, newest first, 30 per page: events of the candidate and of the applications the caller may open. Profile changes carry field names only. A candidate the caller may not open is 404 for every filter and cursor; a cursor that was not issued for this candidate and filter is 400',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    query: candidateHistoryQuerySchema,
    response: candidateHistoryPageSchema,
    errors: [404],
  },
  (ctx, { params, query }) =>
    getCandidateHistory(ctx, params.candidateId, query),
);
