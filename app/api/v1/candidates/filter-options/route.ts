import { candidateFilterOptionsSchema } from '@/lib/schemas/candidate';
import { defineRoute } from '@/server/http/route';
import { getCandidateFilterOptions } from '@/server/services/candidate';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/filter-options',
    operationId: 'getCandidateFilterOptions',
    permission: 'candidate.read',
    summary:
      'Verticals, owners and vacancies that occur among the candidates the caller may open',
    tags: ['Candidates'],
    response: candidateFilterOptionsSchema,
    errors: [404],
  },
  (ctx) => getCandidateFilterOptions(ctx),
);
