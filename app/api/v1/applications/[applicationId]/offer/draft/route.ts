import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { updateOfferDraftSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { editOfferDraft } from '@/server/services/offer-draft';

export const dynamic = 'force-dynamic';
export const PATCH = defineRoute(
  {
    method: 'PATCH',
    path: '/applications/{applicationId}/offer/draft',
    operationId: 'updateOfferDraft',
    permission: 'application.read',
    requireGrant: 'offer.draft',
    idempotent: true,
    summary:
      'Edit the offer draft; a formed letter is removed (OFFER-01). Admin, Head HR and HR. Only Admin and Head HR change the probation length. 400 field errors `nothing_changed`, `positive`, `date_in_past`, `probation_range`, `too_many_lines`, `unsupported_char`; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    body: updateOfferDraftSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    editOfferDraft(ctx, params.applicationId, body, idempotencyKey),
);
