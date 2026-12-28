import {
  fileUrlQuerySchema,
  fileUrlResponseSchema,
} from '@/lib/schemas/candidate-file';
import { offerVersionParamsSchema } from '@/lib/schemas/offer';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { fileStorage } from '@/server/integrations/storage';
import { issueOfferFileUrl } from '@/server/services/offer-letter';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/offer/versions/{offerId}/file-url',
    operationId: 'getOfferFileUrl',
    hideUnless: (auth) =>
      hasAnyGrant(auth, 'application.read') &&
      hasAnyGrant(auth, 'offer.file.read'),
    summary:
      'Mint a 60-second URL for the PDF letter of one offer version (OFFER-02). Admin, Head HR and HR of the vertical; everyone else, and any unknown or foreign version or a version without a letter, gets 404. `inline` opens the PDF, `attachment` downloads it as `offer-{version}.pdf`. Every issue is audited; 429 after 60 URLs per user per minute. The URL appears in no other response and in no log',
    tags: ['Offer'],
    params: offerVersionParamsSchema,
    query: fileUrlQuerySchema,
    response: fileUrlResponseSchema,
    errors: [404, 429, 503],
  },
  (ctx, { params, query }) =>
    issueOfferFileUrl(ctx, params, query, fileStorage()),
);
