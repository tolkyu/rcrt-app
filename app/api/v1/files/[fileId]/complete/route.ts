import {
  fileCompleteResponseSchema,
  fileIdParamsSchema,
} from '@/lib/schemas/candidate-file';
import { fileStorage } from '@/server/integrations/storage';
import { defineRoute } from '@/server/http/route';
import { completeUpload } from '@/server/services/candidate-file';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/files/{fileId}/complete',
    operationId: 'completeFileUpload',
    permission: 'candidate.read',
    requireGrant: 'candidate.file.upload',
    summary:
      'Finish an upload: only the user who asked for the intent, only for a pending file (409 `FILE_NOT_PENDING` otherwise, 409 `UPLOAD_MISSING` when no object arrived yet; any other id is a 404). The server checks the real size and the file signature (PDF, DOC, DOCX with its zip structure, no macro project) and then makes the file the next CV version of the candidate. 429 after 30 completes per user per minute. A failed check removes the object and answers 400 `FILE_CONTENT_MISMATCH` with `macro_enabled` or `content_mismatch`',
    tags: ['Files'],
    params: fileIdParamsSchema,
    response: fileCompleteResponseSchema,
    errors: [403, 404, 409, 429, 503],
  },
  (ctx, { params }) => completeUpload(ctx, params.fileId, fileStorage()),
);
