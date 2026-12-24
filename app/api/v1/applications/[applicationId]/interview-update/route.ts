import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { interviewUpdateSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { updateTlInterview } from '@/server/services/application-interview-change';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/interview-update',
    operationId: 'updateTlInterview',
    permission: 'application.read',
    requireGrant: 'application.interview.manage',
    idempotent: true,
    summary:
      'Change time, link or duration of the Team Lead interview (RESCH-05) before its start; a pending reschedule request closes only when the time changes, a link-only or duration-only change keeps it. After a no-show it creates a new appointment and `scheduledAt` is required. A new time must be in the future. Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin, Head Recruiter of the vertical and the Recruiter who owns the application. 400 for a malformed body, `time_in_past` or `unchanged`; 403 without the grant or for a reader who is not the owner; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `INTERVIEW_ALREADY_STARTED`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: interviewUpdateSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    updateTlInterview(ctx, params.applicationId, body, idempotencyKey),
);
