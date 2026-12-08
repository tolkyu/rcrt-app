import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import { photoRemoveQuerySchema } from '@/lib/schemas/candidate-file';
import { defineRoute } from '@/server/http/route';
import { removeCandidatePhoto } from '@/server/services/candidate-photo';

export const dynamic = 'force-dynamic';
export const DELETE = defineRoute(
  {
    method: 'DELETE',
    path: '/candidates/{candidateId}/photo',
    operationId: 'removeCandidatePhoto',
    permission: 'candidate.read',
    requireGrant: 'candidate.update',
    summary:
      'Remove the candidate photo (CAND-01, D57, D141): Admin, Head Recruiter of the vertical and the Recruiter who sourced or owns the candidate (D159); 403 for a caller without that right, 404 for a candidate the caller may not open. `expectedVersion` is the card `version`: a different current version answers 409 `STALE_STATE`, a candidate without a photo answers 409 `PHOTO_NOT_SET`. A removal bumps the version by 1, queues the stored object for deletion, writes `candidate.photo_removed` without any file detail and an audit row; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    query: photoRemoveQuerySchema,
    response: candidateCardSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, query }) =>
    removeCandidatePhoto(ctx, params.candidateId, query),
);
