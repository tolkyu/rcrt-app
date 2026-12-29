import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { applicationBonusSchema } from '@/lib/schemas/bonus-parts';
import { defineRoute } from '@/server/http/route';
import { getApplicationBonus } from '@/server/services/bonus-parts';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/bonus',
    operationId: 'getApplicationBonus',
    permission: 'application.read',
    summary:
      'The fixed bonus and the parts of one application (BONUS-02, BONUS-14, D28). `terms` only for an Admin, the Head Recruiter of the vertical and the current owner; `parts` by the bonus read scope. 404 for Finance, for a caller without a bonus grant and for a readable application without a bonus right',
    tags: ['Bonuses'],
    params: applicationIdParamsSchema,
    response: applicationBonusSchema,
    errors: [404],
  },
  (ctx, { params }) => getApplicationBonus(ctx, params.applicationId),
);
