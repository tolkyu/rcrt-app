import {
  setVerticalAutoRoutingSchema,
  settingsVerticalSchema,
  verticalIdParamsSchema,
} from '@/lib/schemas/vertical';
import { defineRoute } from '@/server/http/route';
import { setVerticalAutoRouting } from '@/server/services/vertical';

export const dynamic = 'force-dynamic';

export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/settings/verticals/{verticalId}/auto-routing',
    operationId: 'setVerticalAutoRouting',
    permission: 'settings.vertical_flags.manage',
    summary:
      'Switch automatic routing of a vertical on or off (Admin with aal2, audited, `vertical.auto_routing_changed`); the value already stored writes nothing',
    tags: ['Verticals'],
    params: verticalIdParamsSchema,
    body: setVerticalAutoRoutingSchema,
    response: settingsVerticalSchema,
    errors: [404, 409],
  },
  (ctx, { params, body }) =>
    setVerticalAutoRouting(ctx, params.verticalId, body),
);
