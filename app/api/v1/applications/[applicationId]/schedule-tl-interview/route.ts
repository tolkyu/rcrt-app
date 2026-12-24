import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { scheduleTlInterviewSchema } from '@/lib/schemas/interview';
import { defineRoute } from '@/server/http/route';
import { scheduleTlInterview } from '@/server/services/application-interview-schedule';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/schedule-tl-interview',
    operationId: 'scheduleTlInterview',
    permission: 'application.read',
    requireGrant: 'application.move.tl_interview',
    idempotent: true,
    summary:
      'Schedule the Team Lead interview (PIPE-08, transition T08 `SUBMITTED_TO_TL → TL_INTERVIEW`). Not released until its dialog exists: every call with the current version answers 409 `INVALID_TRANSITION`. Once released: Admin, Head Recruiter of the vertical and the Recruiter who owns the application; needs the Team Lead accept and an `OPEN` vacancy; the interviewer is the Team Lead of the application. `scheduledAt` is an instant with an offset in the future, `meetUrl` a Google Meet link, `durationMinutes` 5 to 480 (45 by default). Stores a `TL_INTERVIEW` row, moves the stage counters and writes `application.stage_changed {via: SCHEDULE_TL_INTERVIEW}`, `interview.scheduled` and an audit row. Queues the candidate invitation and reminders in the same transaction, or marks the invitation for manual sending. 400 for a malformed body or a past time (`time_in_past`); 403 without the grant or for a reader who is not the owner; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION`, `TL_NOT_ACCEPTED`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `VACANCY_HAS_NO_TEAM_LEAD`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: scheduleTlInterviewSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    scheduleTlInterview(ctx, params.applicationId, body, idempotencyKey),
);
