import { rejectionReasonOptionsSchema } from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { listRejectionReasons } from '@/server/services/rejection-reasons';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/rejection-reasons',
    operationId: 'listRejectionReasons',
    permission: 'application.read',
    requireGrant: 'application.reject.recruiting',
    summary:
      'Active rejection reasons the reject form offers, in list order (Q-69, Q-118). 403 without the right to reject, 404 without any application access',
    tags: ['Applications'],
    response: rejectionReasonOptionsSchema,
    errors: [403, 404],
  },
  (ctx) => listRejectionReasons(ctx),
);
