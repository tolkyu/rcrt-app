import {
  globalSearchBodySchema,
  globalSearchResultSchema,
} from '@/lib/schemas/global-search';
import { defineRoute } from '@/server/http/route';
import { searchEverywhere } from '@/server/services/global-search';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/search',
    operationId: 'searchEverywhere',
    summary:
      'Ctrl+K search: up to 10 candidates and 10 vacancies the caller may open, no total. Candidates match by name; email, phone and Telegram match only for callers who may read contacts, and a phone query without that right returns an empty 200. Vacancies match by title or V-number. The text travels in the body, never in a URL; 400 `SEARCH_QUERY_TOO_SHORT` below 3 characters (5 digits for a phone); 404 for a caller who may read neither candidates nor vacancies; 429 after 120 searches per user per minute',
    tags: ['Search'],
    body: globalSearchBodySchema,
    response: globalSearchResultSchema,
    errors: [404, 429],
  },
  (ctx, { body }) => searchEverywhere(ctx, body),
);
