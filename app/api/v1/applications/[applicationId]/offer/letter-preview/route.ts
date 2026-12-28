import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { offerPreviewQuerySchema } from '@/lib/schemas/offer';
import { pdfFileSchema } from '@/lib/schemas/offer-template';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { previewOfferLetter } from '@/server/services/offer-letter';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/offer/letter-preview',
    operationId: 'previewOfferLetter',
    hideUnless: (auth) =>
      hasAnyGrant(auth, 'application.read') &&
      hasAnyGrant(auth, 'offer.file.read'),
    summary:
      'PDF of the offer draft with a watermark; nothing is stored (OFFER-02). Admin, Head HR and HR of the vertical; everyone else gets 404. Every preview is audited. 400 `unsupported_char`; 409 `INVALID_TRANSITION`, `OFFER_TEMPLATE_MISSING`; 429 after 10 previews per user per minute; 503 `OFFER_RENDER_FAILED`',
    tags: ['Offer'],
    params: applicationIdParamsSchema,
    query: offerPreviewQuerySchema,
    response: pdfFileSchema,
    download: {
      mediaType: 'application/pdf',
      fileName: 'offer-letter-preview.pdf',
      disposition: 'inline',
    },
    errors: [404, 409, 429, 503],
  },
  (ctx, { params, query }) =>
    previewOfferLetter(ctx, params.applicationId, query.signerId),
);
