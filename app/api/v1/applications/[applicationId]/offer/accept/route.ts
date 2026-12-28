import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { acceptOfferSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { acceptOfferVersion } from '@/server/services/offer-outcome';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/offer/accept',
    operationId: 'acceptOffer',
    permission: 'application.read',
    requireGrant: 'offer.outcome.record',
    idempotent: true,
    summary:
      'Record that the candidate accepted the sent offer; the application stays at OFFER (OFFER-03). Admin, Head HR and HR. 400 field error `before_letter_date` (start before the letter date) or `date_in_past` (start before the acceptance day); 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `OFFER_EXPIRED`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: acceptOfferSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    acceptOfferVersion(ctx, params.applicationId, body, idempotencyKey),
);
