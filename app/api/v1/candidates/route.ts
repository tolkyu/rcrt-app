import {
  candidateListQuerySchema,
  candidatePageSchema,
} from '@/lib/schemas/candidate';
import { defineRoute } from '@/server/http/route';
import { listCandidatePage } from '@/server/services/candidate';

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
