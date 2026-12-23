import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { interviewPassSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { passTlInterview } from '@/server/services/application-interview-result';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/interview-pass',
    operationId: 'passTlInterview',
    permission: 'application.read',
    requireGrant: 'application.move.polygraph',
    idempotent: true,
    summary:
      'Record «Passed» for the Team Lead interview (PIPE-07, transition T09 `TL_INTERVIEW → POLYGRAPH`). Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin, Head Recruiter of the vertical, the Recruiter who owns the application and its Team Lead (anyone but the Team Lead records it on behalf); the interview must have started and the vacancy must be `OPEN`. `feedback` 10 to 2000 characters. Completes the interview, closes an open reschedule request, moves the stage counters and writes `application.stage_changed {via: TL_INTERVIEW_PASS}`, `interview.result_recorded` and an audit row. 400 for a malformed body; 403 without the grant or for a reader without the right; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `INTERVIEW_NOT_HELD`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: interviewPassSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    passTlInterview(ctx, params.applicationId, body, idempotencyKey),
);
