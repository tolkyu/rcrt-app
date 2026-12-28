import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { createOfferVersionSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { createOfferVersion } from '@/server/services/offer-draft';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/offer/versions',
    operationId: 'createOfferVersion',
    permission: 'application.read',
    requireGrant: 'offer.draft',
    idempotent: true,
    summary:
      'Create the first offer draft, or a new version after a declined, expired or superseded one (OFFER-01, OFFER-04): Admin, Head HR and HR. A version over a sent or accepted offer replaces it at once: Admin and Head HR; over an accepted one `comment` is required and the vacancy is open (D267, D268). Only Admin and Head HR change the probation length. 400 field errors `required` (terms or comment), `positive`, `date_in_past`, `probation_range`, `too_many_lines`, `unsupported_char`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_NOT_OPEN`, `VACANCY_ON_HOLD`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: createOfferVersionSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    createOfferVersion(ctx, params.applicationId, body, idempotencyKey),
);
