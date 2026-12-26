import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { polygraphAssigneesSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { listPolygraphAssignees } from '@/server/services/polygraph-assign';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/polygraph/assignees',
    operationId: 'listPolygraphAssignees',
    permission: 'application.read',
    requireGrant: 'polygraph.assign',
    summary:
      'Active HR and Head HR of the application vertical who may run its polygraph (POLY-01). Admin and Head HR of the vertical. 403 without the grant; 404 for an application the caller cannot read',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    response: polygraphAssigneesSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => listPolygraphAssignees(ctx, params.applicationId),
);
