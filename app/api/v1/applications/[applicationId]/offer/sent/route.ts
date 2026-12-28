import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { markOfferSentSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { markOfferVersionSent } from '@/server/services/offer-sent';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/offer/sent',
    operationId: 'markOfferSent',
    permission: 'application.read',
    requireGrant: 'offer.send',
    idempotent: true,
    summary:
      'Mark the formed letter as sent by hand; the app sends nothing (OFFER-02, D209). Admin and Head HR. 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `OFFER_LETTER_MISSING`, `OFFER_LETTER_OUTDATED`, `OFFER_LETTER_NOT_DUE` (before the letter date, Kyiv), `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: markOfferSentSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    markOfferVersionSent(ctx, params.applicationId, body, idempotencyKey),
);
