import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { assignPolygraphSchema } from '@/lib/schemas/polygraph';
import { defineRoute } from '@/server/http/route';
import { assignPolygraph } from '@/server/services/polygraph-assign';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/polygraph/assign',
    operationId: 'assignPolygraph',
    permission: 'application.read',
    requireGrant: ['polygraph.assign', 'polygraph.assign.self'],
    idempotent: true,
    summary:
      'Assign the open polygraph to an HR (POLY-01, D246). Admin and Head HR of the vertical assign or reassign any active HR or Head HR of the vertical; an HR may only send their own id and only for an unassigned attempt. A first assignment needs a vacancy that is not on hold or cancelled; a reassignment works on every vacancy status. An attempt waiting for review moves only with `handover: true`, the ROLE-06 handover. 400 `not_eligible` or `nothing_changed`; 403 without the grant or for an HR naming another person; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    body: assignPolygraphSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    assignPolygraph(ctx, params.applicationId, body, idempotencyKey),
);
