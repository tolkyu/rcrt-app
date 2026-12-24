import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { rescheduleProposalSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { requestReschedule } from '@/server/services/application-reschedule';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/reschedule-request',
    operationId: 'requestTlReschedule',
    permission: 'application.read',
    requireGrant: 'application.interview.reschedule_request',
    idempotent: true,
    summary:
      'Ask for another interview time with 1 to 3 slots and a comment (RESCH-01) before the interview starts. A counter-proposal that waits for the Team Lead closes and a new request replaces it. From the second request of the application the Head Recruiter is addressed (RESCH-03). Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin and the Team Lead of the application. 400 for a malformed body, `time_in_past` for a slot; 403 without the grant; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `INTERVIEW_ALREADY_STARTED`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: rescheduleProposalSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    requestReschedule(ctx, params.applicationId, body, idempotencyKey),
);
