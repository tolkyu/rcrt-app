import {
  candidateEmailListSchema,
  candidateEmailParamsSchema,
  resendEmailSchema,
} from '@/lib/schemas/candidate-email';
import { sendAfterResponse } from '@/server/jobs/send-after';
import { resendCandidateEmail } from '@/server/services/candidate-email';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/candidate-emails/{deliveryId}/resend',
    operationId: 'resendCandidateEmail',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    idempotent: true,
    summary:
      'Queue the latest letter of the open interview again (PIPE-05, D200), for Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Only a `FAILED`, `SKIPPED` or `MANUAL_REQUIRED` letter. 409 `STALE_STATE`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `LETTER_NOT_SENDABLE` with `details.reason`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. 403 for Team Lead, Head HR, HR and a reader without write scope; 404 for Finance and for an application the caller cannot read',
    tags: ['Applications'],
    params: candidateEmailParamsSchema,
    body: resendEmailSchema,
    response: candidateEmailListSchema,
    errors: [403, 404, 409, 429],
  },
  async (ctx, { params, body, idempotencyKey }) => {
    const { list, dueIds } = await resendCandidateEmail(
      ctx,
      params.applicationId,
      params.deliveryId,
      body,
      idempotencyKey,
    );
    sendAfterResponse(dueIds, ctx.requestId);
    return list;
  },
);
