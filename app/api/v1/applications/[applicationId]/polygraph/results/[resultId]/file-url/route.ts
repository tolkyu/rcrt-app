import {
  fileUrlQuerySchema,
  fileUrlResponseSchema,
} from '@/lib/schemas/candidate-file';
import { polygraphResultParamsSchema } from '@/lib/schemas/polygraph';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { fileStorage } from '@/server/integrations/storage';
import { issuePolygraphFileUrl } from '@/server/services/polygraph-file';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/polygraph/results/{resultId}/file-url',
    operationId: 'getPolygraphFileUrl',
    hideUnless: (auth) =>
      hasAnyGrant(auth, 'application.read') &&
      hasAnyGrant(auth, 'polygraph.file.read'),
    summary:
      'Mint a 60-second URL for the PDF of one polygraph result (POLY-04). Admin, Head HR and HR of the vertical; everyone else, and any unknown or foreign result, gets 404. `inline` opens the PDF, `attachment` downloads it as `polygraph-{attempt}-{revision}.pdf`. Every issue is audited; 409 `FILE_CHANGED` when the stored object no longer matches; 429 after 60 URLs per user per minute. The URL appears in no other response and in no log',
    tags: ['Polygraph'],
    params: polygraphResultParamsSchema,
    query: fileUrlQuerySchema,
    response: fileUrlResponseSchema,
    errors: [404, 409, 429, 503],
  },
  (ctx, { params, query }) =>
    issuePolygraphFileUrl(ctx, params, query, fileStorage()),
);
