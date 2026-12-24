import {
  candidateEmailListSchema,
  candidateEmailParamsSchema,
  markEmailSentSchema,
} from '@/lib/schemas/candidate-email';
import { markCandidateEmailSent } from '@/server/services/candidate-email';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/candidate-emails/{deliveryId}/mark-sent',
    operationId: 'markCandidateEmailSent',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    idempotent: true,
    summary:
      'Mark the latest letter of the open interview as sent by hand (PIPE-05, D200), for Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Only a `MANUAL_REQUIRED` or `FAILED` letter, before the start; `sentOn` from the Kyiv day of the letter to today. 409 `STALE_STATE`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. 403 for Team Lead, Head HR, HR and a reader without write scope; 404 for Finance and for an application the caller cannot read',
    tags: ['Applications'],
    params: candidateEmailParamsSchema,
    body: markEmailSentSchema,
    response: candidateEmailListSchema,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    markCandidateEmailSent(
      ctx,
      params.applicationId,
      params.deliveryId,
      body,
      idempotencyKey,
    ),
);
