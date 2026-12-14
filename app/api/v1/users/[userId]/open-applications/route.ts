import {
  openApplicationsQuerySchema,
  openApplicationsSchema,
} from '@/lib/schemas/open-applications';
import { userParamsSchema } from '@/lib/schemas/user';
import { defineRoute } from '@/server/http/route';
import { listOpenApplicationsOfUser } from '@/server/services/application-reassign';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/users/{userId}/open-applications',
    operationId: 'listOpenApplicationsOfUser',
    permission: 'application.read',
    requireGrant: 'application.reassign_owner',
    summary:
      'Active applications the user owns, as open work for deactivation and role removal (ROLE-06, D24, D43): the first 50 by age with the total, plus the eligible replacement recruiters of their verticals. Admin sees all verticals, a Head Recruiter only their own; closed and soft-deleted applications are not listed',
    tags: ['Applications'],
    params: userParamsSchema,
    query: openApplicationsQuerySchema,
    response: openApplicationsSchema,
    errors: [400, 403, 404],
  },
  (ctx, { params, query }) =>
    listOpenApplicationsOfUser(ctx, params.userId, query),
);
