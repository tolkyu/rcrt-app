import {
  offerTemplateResponseSchema,
  offerTemplateSchema,
  saveOfferTemplateSchema,
} from '@/lib/schemas/offer-template';
import { defineRoute } from '@/server/http/route';
import {
  getOfferTemplate,
  saveOfferTemplate,
} from '@/server/services/offer-template';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/settings/offer-template',
    operationId: 'getOfferTemplate',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    summary: 'The offer letter template or `null` (Admin with 2FA)',
    tags: ['Offer'],
    response: offerTemplateResponseSchema,
    errors: [403, 404],
  },
  (ctx) => getOfferTemplate(ctx),
);

export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/settings/offer-template',
    operationId: 'saveOfferTemplate',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    idempotent: true,
    summary:
      'Create or save the offer letter template (Admin with 2FA; audited without content). 400 `required`, `unknown_field`, `too_many_fields`, `unsupported_char`; 409 `OFFER_TEMPLATE_CHANGED` or `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute',
    tags: ['Offer'],
    body: saveOfferTemplateSchema,
    response: offerTemplateSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) =>
    saveOfferTemplate(ctx, body, idempotencyKey),
);
