import {
  uploadIntentResponseSchema,
  uploadIntentSchema,
} from '@/lib/schemas/candidate-file';
import { fileStorage } from '@/server/integrations/storage';
import { defineRoute } from '@/server/http/route';
import { createUploadIntent } from '@/server/services/candidate-file';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/files/upload-intents',
    operationId: 'createFileUploadIntent',
    permission: 'candidate.read',
    requireGrant: ['candidate.file.upload', 'polygraph.result.record'],
    summary:
      'Ask for a signed upload URL for one CV, attachment or photo of a candidate (CAND-01, D57, D158). Admin, Head Recruiter and Recruiter who may edit the candidate (D159); 403 for anyone else who can open it, 404 for a candidate the caller cannot open. A CV is PDF, DOC or DOCX up to 10 MiB; an attachment is PDF, DOC, DOCX, PNG or JPEG up to 10 MiB; a photo is JPEG, PNG or WebP up to 2 MiB and carries the candidate card `expectedVersion` (a different current version answers 409 `STALE_STATE`). The declared type must match the extension, otherwise 400 with a field error (`type_not_allowed`, `mime_mismatch`, `too_large`). The object key is server-generated and never contains the name; 429 after 20 intents per user per minute. `purpose: polygraph` with `entityType: application` is for one polygraph conclusion (POLY-03): Admin, Head HR and HR of the vertical only, PDF up to 15 MiB, the current attempt must be ready for a result (409 `INVALID_TRANSITION`, `POLYGRAPH_NOT_STARTED`); 403 without the grant, 404 for an application the caller cannot read',
    tags: ['Files'],
    body: uploadIntentSchema,
    response: uploadIntentResponseSchema,
    successStatus: 201,
    errors: [400, 403, 404, 409, 429, 503],
  },
  (ctx, { body }) => createUploadIntent(ctx, body, fileStorage()),
);
