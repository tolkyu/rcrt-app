import {
  candidateFileRemoveParamsSchema,
  candidateFilesSchema,
} from '@/lib/schemas/candidate-file';
import { defineRoute } from '@/server/http/route';
import { removeCandidateFile } from '@/server/services/candidate-file';

export const dynamic = 'force-dynamic';
export const DELETE = defineRoute(
  {
    method: 'DELETE',
    path: '/candidates/{candidateId}/files/{fileId}',
    operationId: 'removeCandidateFile',
    permission: 'candidate.read',
    requireGrant: 'candidate.file.upload',
    summary:
      'Soft-remove one attachment of a candidate (CAND-01-3, D141): the user who uploaded it, the Head Recruiter of the vertical or an Admin; 403 for anyone else who can open the candidate, 404 for a candidate or file the caller may not open. A CV version is never removed (409 `FILE_NOT_REMOVABLE`); an attachment that is already removed answers 409 `FILE_ALREADY_REMOVED`. Writes `candidate.file_removed` and an audit row, keeps the stored object until a purge, and answers with the refreshed file list; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateFileRemoveParamsSchema,
    response: candidateFilesSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params }) =>
    removeCandidateFile(ctx, params.candidateId, params.fileId),
);
