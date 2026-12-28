import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { offerSignersSchema } from '@/lib/schemas/offer';
import { defineRoute } from '@/server/http/route';
import { listSigners } from '@/server/services/offer-letter';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/offer/signers',
    operationId: 'listOfferSigners',
    permission: 'application.read',
    requireGrant: 'offer.send',
    summary:
      'Active Head HR of the application vertical whose name may be printed on the offer letter (OFFER-02). Admin and Head HR of the vertical. 403 without the grant; 404 for an application the caller cannot read',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    response: offerSignersSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => listSigners(ctx, params.applicationId),
);
