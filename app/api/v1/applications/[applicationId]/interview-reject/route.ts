import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { interviewRejectSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { rejectTlInterview } from '@/server/services/application-interview-result';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/interview-reject',
    operationId: 'rejectTlInterview',
    permission: 'application.read',
    requireGrant: 'application.interview.reject',
    idempotent: true,
    summary:
      'Record «Not passed» for the Team Lead interview (PIPE-07, transition T10 `TL_INTERVIEW → REJECTED`). Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin, Head Recruiter of the vertical, the Recruiter who owns the application and its Team Lead (anyone but the Team Lead records it on behalf); the interview must have started; any vacancy status. `reasonCode` `TL_INTERVIEW_FAILED`, `SALARY_MISMATCH` or `OTHER`; `feedback` 10 to 2000 characters. Rejects with the 5 second undo window before the hand-over, completes the interview, closes an open reschedule request and writes `application.stage_changed {via: TL_INTERVIEW_REJECT}`, `interview.result_recorded` and an audit row. 400 for a malformed body or `unknown_reason`; 403 without the grant or for a reader without the right; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `INTERVIEW_NOT_HELD`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: interviewRejectSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    rejectTlInterview(ctx, params.applicationId, body, idempotencyKey),
);
