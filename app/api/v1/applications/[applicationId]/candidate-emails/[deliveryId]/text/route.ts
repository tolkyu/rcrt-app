import {
  candidateEmailParamsSchema,
  candidateEmailTextSchema,
} from '@/lib/schemas/candidate-email';
import { getCandidateEmailText } from '@/server/services/candidate-email';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/candidate-emails/{deliveryId}/text',
    operationId: 'getCandidateEmailText',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Ready text of a letter to send by hand (PIPE-05, D200), for Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Holds the candidate name, the time and the meeting link; never cached. 409 `STALE_STATE` when the letter cannot be marked. 403 for Team Lead, Head HR, HR and a reader without write scope; 404 for Finance and for an application the caller cannot read',
    tags: ['Applications'],
    params: candidateEmailParamsSchema,
    response: candidateEmailTextSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params }) =>
    getCandidateEmailText(ctx, params.applicationId, params.deliveryId),
);
