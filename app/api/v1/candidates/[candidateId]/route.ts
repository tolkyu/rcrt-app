import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import { defineRoute } from '@/server/http/route';
import { getCandidateCard } from '@/server/services/candidate-card';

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
