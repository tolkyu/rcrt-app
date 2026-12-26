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
    requireGrant: ['candidate.file.upload', 'polygraph.result.record'],
    summary:
      'Finish an upload: only the user who asked for the intent, only for a pending file (409 `FILE_NOT_PENDING` otherwise, 409 `UPLOAD_MISSING` when no object arrived yet; any other id is a 404, or a 403 for a caller who may not upload candidate files). The server checks the real size and the file signature and then makes a CV (PDF, DOC, DOCX with its zip structure, no macro project) the next CV version of the candidate, adds an attachment (PDF, DOC, DOCX, PNG or JPEG), or re-encodes a photo (decoded, rotated, at most 1024 px, metadata dropped; JPEG, PNG or WebP) and makes the clean copy the current candidate photo, bumping the card version. A photo whose bound `expectedVersion` no longer matches answers 409 `STALE_STATE` and the upload is removed. 429 after 30 completes per user per minute. A failed check removes the object and answers 400 `FILE_CONTENT_MISMATCH` with `macro_enabled`, `content_mismatch`, `image_invalid` or `too_large`. A polygraph conclusion is checked for the PDF signature and size, adds no history row and answers `kind: POLYGRAPH`; it is stored with a result by `POST /applications/{applicationId}/polygraph/result`, otherwise it is removed after 24 hours',
    tags: ['Files'],
    params: fileIdParamsSchema,
    response: fileCompleteResponseSchema,
    errors: [403, 404, 409, 429, 503],
  },
  (ctx, { params }) => completeUpload(ctx, params.fileId, fileStorage()),
);
