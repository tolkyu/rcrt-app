import { candidateFilesSchema } from '@/lib/schemas/candidate-file';
import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import { defineRoute } from '@/server/http/route';
import { getCandidateFiles } from '@/server/services/candidate-file-list';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}/files',
    operationId: 'getCandidateFiles',
    permission: 'candidate.file.read',
    summary:
      'The ready CV versions of a candidate, current first, for the «Резюме» block of the card (CAND-01-3, D29, D48) with `canUpload` for the caller. Same read scope as `GET /files/{fileId}/url`: Admin, Head Recruiter in the vertical, the owner or sourcer Recruiter, Head HR and HR from Polygraph, and the Team Lead the candidate was submitted to; a candidate the caller may not open or read files of (including Finance and other verticals) is 404. The response holds the sanitized original file name (D169, same value as the download Content-Disposition), no URL and no storage key; a URL is minted per file on demand and audited',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    response: candidateFilesSchema,
    errors: [404],
  },
  (ctx, { params }) => getCandidateFiles(ctx, params.candidateId),
);
