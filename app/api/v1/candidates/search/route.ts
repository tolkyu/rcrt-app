import {
  candidatePageSchema,
  candidateSearchBodySchema,
} from '@/lib/schemas/candidate';
import { defineRoute } from '@/server/http/route';
import { searchCandidatePage } from '@/server/services/candidate';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/candidates/search',
    operationId: 'searchCandidates',
    permission: 'candidate.read',
    summary:
      'Search the candidates the caller may open by name; email, phone and Telegram match only for callers who may read contacts. The text travels in the body, never in a URL; 400 `SEARCH_QUERY_TOO_SHORT` below 3 characters (5 digits for a phone); 429 after 120 searches per user per minute',
    tags: ['Candidates'],
    body: candidateSearchBodySchema,
    response: candidatePageSchema,
    errors: [404, 429],
  },
  (ctx, { body }) => searchCandidatePage(ctx, body),
);
