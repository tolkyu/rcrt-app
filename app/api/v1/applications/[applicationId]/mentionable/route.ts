import { applicationIdParamsSchema } from '@/lib/schemas/application';
import {
  mentionableQuerySchema,
  mentionableSchema,
} from '@/lib/schemas/comment';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { listMentionable } from '@/server/services/comment-mentions';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/mentionable',
    operationId: 'listMentionable',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'People the caller can mention on this application (CAND-04, D231): active, activated users other than the caller who can read it. When the candidate is in another vertical only an Admin qualifies; on a closed application a user who reads it only as Team Lead does not. At most 10, the owner, Team Lead and sourcer first, then by name; `q` matches part of the name. No email, phone, cursor or total. 404 for Finance and for an application the caller cannot read; 429 `RATE_LIMITED` after 120 searches per user per minute, shared with the other searches',
    tags: ['Comments'],
    params: applicationIdParamsSchema,
    query: mentionableQuerySchema,
    response: mentionableSchema,
    errors: [403, 404, 429],
  },
  (ctx, { params, query }) =>
    listMentionable(ctx, params.applicationId, query.q),
);
