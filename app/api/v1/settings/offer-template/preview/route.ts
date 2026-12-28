import { pdfFileSchema } from '@/lib/schemas/offer-template';
import { defineRoute } from '@/server/http/route';
import { previewOfferTemplate } from '@/server/services/offer-template';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/settings/offer-template/preview',
    operationId: 'previewOfferTemplate',
    permission: 'vertical.read',
    requireGrant: 'settings.reference_data.manage',
    summary:
      'PDF of the saved template with field names in place of values (Admin with 2FA; not stored). 409 `OFFER_TEMPLATE_MISSING`; 429 after 10 previews per user per minute; 503 `OFFER_RENDER_FAILED`',
    tags: ['Offer'],
    response: pdfFileSchema,
    download: {
      mediaType: 'application/pdf',
      fileName: 'offer-template-preview.pdf',
      disposition: 'inline',
    },
    errors: [403, 404, 409, 429, 503],
  },
  (ctx) => previewOfferTemplate(ctx),
);
