import {
  routingPreviewQuerySchema,
  routingPreviewSchema,
} from '@/lib/schemas/routing-submit';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { previewRouting } from '@/server/services/application-submit-position';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/routing-preview',
    operationId: 'previewRouting',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.create'),
    summary:
      'The vacancy and Team Lead that «Подати на посаду» would choose now (ROUTE-02), with the warnings to confirm; `choice` is null when no open vacancy of the position has an eligible Team Lead. Admin, Head Recruiter and Recruiter; 404 for everyone else and for a candidate the caller cannot read; 409 `ACTIVE_APPLICATION_IN_GROUP` (`details.vacancyId` only when readable), `POSITION_INACTIVE`',
    tags: ['Applications'],
    query: routingPreviewQuerySchema,
    response: routingPreviewSchema,
    errors: [404, 409],
  },
  (ctx, { query }) => previewRouting(ctx, query),
);
