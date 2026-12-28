import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { offerViewSchema } from '@/lib/schemas/offer-read';
import { defineRoute } from '@/server/http/route';
import { getApplicationOffer } from '@/server/services/offer-read';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/offer',
    operationId: 'getApplicationOffer',
    permission: 'application.read',
    requireGrant: 'offer.read',
    summary:
      'Read the offer of an application (VIS-01, OFFER-01..04, D264). The only response with offer salary and terms; never cached and each response with a salary is audited. Admin, Head HR and HR read drafts, the decline comment and warnings; other application readers read the terms of sent versions only and the state `PREPARING` while the latest version is a draft. 403 without the grant; 404 for an application the caller cannot read',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    response: offerViewSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => getApplicationOffer(ctx, params.applicationId),
);
