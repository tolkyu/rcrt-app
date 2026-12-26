import {
  createPolygraphLocationSchema,
  polygraphLocationListSchema,
  polygraphLocationSchema,
} from '@/lib/schemas/polygraph-location';
import { defineRoute } from '@/server/http/route';
import {
  createPolygraphLocation,
  listPolygraphLocations,
} from '@/server/services/polygraph-location';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/settings/polygraph-locations',
    operationId: 'listSettingsPolygraphLocations',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    summary: 'All polygraph places, switched off included (Admin with 2FA)',
    tags: ['Polygraph'],
    response: polygraphLocationListSchema,
    errors: [403, 404],
  },
  (ctx) => listPolygraphLocations(ctx),
);

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/settings/polygraph-locations',
    operationId: 'createPolygraphLocation',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    idempotent: true,
    summary:
      'Add a polygraph place (Admin with 2FA; audited). 409 `LOCATION_NAME_TAKEN` or `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute',
    tags: ['Polygraph'],
    body: createPolygraphLocationSchema,
    response: polygraphLocationSchema,
    successStatus: 201,
    errors: [403, 404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) =>
    createPolygraphLocation(ctx, body, idempotencyKey),
);
