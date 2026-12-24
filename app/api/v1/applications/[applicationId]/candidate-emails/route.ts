import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { candidateEmailListSchema } from '@/lib/schemas/candidate-email';
import { listCandidateEmails } from '@/server/services/candidate-email';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/candidate-emails',
    operationId: 'listCandidateEmails',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Candidate letters of the application, newest first (PIPE-05, D200), for Admin, Head Recruiter of the vertical and the Recruiter who owns the application; a sourcer reads them without actions. `UNCERTAIN` means the provider result is unknown. 403 for Team Lead, Head HR, HR and a reader without write scope; 404 for Finance and for an application the caller cannot read',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: candidateEmailListSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => listCandidateEmails(ctx, params.applicationId),
);
