import {
  fileIdParamsSchema,
  fileUrlQuerySchema,
  fileUrlResponseSchema,
} from '@/lib/schemas/candidate-file';
import { fileStorage } from '@/server/integrations/storage';
import { defineRoute } from '@/server/http/route';
import { issueFileUrl } from '@/server/services/candidate-file';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/files/{fileId}/url',
    operationId: 'getFileUrl',
    permission: 'candidate.file.read',
    summary:
      'Mint a 60-second URL for a candidate CV after re-checking that the caller may open the candidate and read its files; a file the caller may not read, or an unknown one, is a 404. `inline` applies to PDF only, DOC and DOCX are always attachments and carry `scanned: false`. Every issue is audited; 409 `FILE_CHANGED` when the stored object no longer matches; 429 after 60 URLs per user per minute. The URL appears in no other response and in no log',
    tags: ['Files'],
    params: fileIdParamsSchema,
    query: fileUrlQuerySchema,
    response: fileUrlResponseSchema,
    errors: [404, 409, 429, 503],
  },
  (ctx, { params, query }) =>
    issueFileUrl(ctx, params.fileId, query, fileStorage()),
);
