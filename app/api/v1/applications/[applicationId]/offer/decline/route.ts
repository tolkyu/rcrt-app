import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { declineOfferSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { declineOfferVersion } from '@/server/services/offer-outcome';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/offer/decline',
    operationId: 'declineOffer',
    permission: 'application.read',
    requireGrant: 'offer.outcome.record',
    idempotent: true,
    summary:
      'Record that the candidate declined the sent offer, on any vacancy status (OFFER-03, D272). Admin, Head HR and HR. 400 field errors `unknown_reason`, `required`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `OFFER_EXPIRED`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: declineOfferSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    declineOfferVersion(ctx, params.applicationId, body, idempotencyKey),
);
