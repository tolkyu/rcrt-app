import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { formOfferLetterSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { fileStorage } from '@/server/integrations/storage';
import { formOfferLetter } from '@/server/services/offer-letter';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/offer/letter',
    operationId: 'formOfferLetter',
    permission: 'application.read',
    requireGrant: 'offer.send',
    idempotent: true,
    summary:
      'Form the PDF letter of the offer draft; forming again replaces it (OFFER-02). Admin and Head HR. The printed name is the forming Head HR; an Admin sends `signerId`. 400 field errors `date_in_past`, `before_letter_date`, `required`, `not_eligible`, `unsupported_char`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `OFFER_SIGNER_MISSING`, `OFFER_TEMPLATE_MISSING`, `OFFER_TEMPLATE_CHANGED`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`; 503 `OFFER_RENDER_FAILED` or `STORAGE_UNAVAILABLE`, nothing saved',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: formOfferLetterSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429, 503],
  },
  (ctx, { params, body, idempotencyKey }) =>
    formOfferLetter(
      ctx,
      params.applicationId,
      body,
      idempotencyKey,
      fileStorage(),
    ),
);
