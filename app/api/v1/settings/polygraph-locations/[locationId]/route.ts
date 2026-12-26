import {
  patchPolygraphLocationSchema,
  polygraphLocationParamsSchema,
  polygraphLocationSchema,
} from '@/lib/schemas/polygraph-location';
import { defineRoute } from '@/server/http/route';
import { patchPolygraphLocation } from '@/server/services/polygraph-location';

export const dynamic = 'force-dynamic';

export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/settings/polygraph-locations/{locationId}',
    operationId: 'patchPolygraphLocation',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    idempotent: true,
    summary:
      'Edit, switch off or switch on a polygraph place (Admin with 2FA; audited; no-op when nothing changes). 409 `LOCATION_NAME_TAKEN`, `STALE_STATE` or `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute',
    tags: ['Polygraph'],
    params: polygraphLocationParamsSchema,
    body: patchPolygraphLocationSchema,
    response: polygraphLocationSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    patchPolygraphLocation(ctx, params.locationId, body, idempotencyKey),
);
