import {
  applicationIdParamsSchema,
  applicationSchema,
  moveApplicationBackSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { moveApplicationBack } from '@/server/services/application-move-back';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/move-back',
    operationId: 'moveApplicationBack',
    permission: 'application.read',
    requireGrant: [
      'application.move_back.recruiting',
      'application.move_back.hr',
    ],
    idempotent: true,
    summary:
      'Take an application back one step (PIPE-06, transition T25). `SUBMITTED_TO_TL → IN_WORK` and `TL_INTERVIEW → SUBMITTED_TO_TL`: Admin and Head Recruiter of the vertical; `POLYGRAPH → TL_INTERVIEW` and `OFFER → POLYGRAPH`: Admin, Head Recruiter and Head HR of the vertical. The vacancy may be `ON_HOLD` or `FILLED`, not `CANCELLED` except from `SUBMITTED_TO_TL`. From `SUBMITTED_TO_TL` clears `tl_decision`, who and when it was taken and both reminder dates and re-opens the completed screening; from `TL_INTERVIEW` cancels the open interview, closes its reschedule request and keeps the accept; from `POLYGRAPH` cancels the open polygraph attempt, re-opens the completed Team Lead interview and clears its result; from `OFFER` creates a new polygraph attempt, `ASSIGNED` to the previous HR when eligible, else `UNASSIGNED`. Recomputes `max_stage_reached`, moves the stage counters and writes `application.stage_changed {via: MOVE_BACK}` (the comment only in the purgeable side row) and an audit row. 400 for an empty comment or unknown fields; 403 without the grant of the source stage; 404 for an application the caller cannot read; 409 `STALE_STATE` when `expectedVersion` differs (also for the loser of two simultaneous writes), `PROBATION_IMMUTABLE` at `PROBATION`, `INVALID_TRANSITION` at any other stage, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: moveApplicationBackSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    moveApplicationBack(ctx, params.applicationId, body, idempotencyKey),
);
