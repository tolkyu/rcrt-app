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
    requireGrant: 'candidate.file.upload',
    summary:
      'Ask for a signed upload URL for one CV of a candidate (CAND-01). Admin, Head Recruiter and Recruiter who may edit the candidate; 403 for anyone else who can open it, 404 for a candidate the caller cannot open. PDF, DOC or DOCX up to 10 MiB, the declared type matching the extension, otherwise 400 with a field error (`type_not_allowed`, `mime_mismatch`, `too_large`). The object key is server-generated and never contains the name; 429 after 20 intents per user per minute',
    tags: ['Files'],
    body: uploadIntentSchema,
    response: uploadIntentResponseSchema,
    successStatus: 201,
    errors: [403, 404, 429, 503],
  },
  (ctx, { body }) => createUploadIntent(ctx, body, fileStorage()),
);
