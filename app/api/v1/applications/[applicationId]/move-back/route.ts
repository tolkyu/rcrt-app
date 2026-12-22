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
    requireGrant: 'application.move_back.recruiting',
    idempotent: true,
    summary:
      'Take an application back from the Team Lead (PIPE-06, transition T25 `SUBMITTED_TO_TL → IN_WORK`): Admin and Head Recruiter of the vertical; the vacancy may be `ON_HOLD`, `FILLED` or `CANCELLED`. Clears `tl_decision`, who and when it was taken and both reminder dates, keeps `submitted_at`, re-opens the completed screening as `SCHEDULED` so its Meet link is kept, recomputes `max_stage_reached` (the Team Lead stops seeing the application), moves the stage counters and writes `application.stage_changed {via: MOVE_BACK}` (the comment only in the purgeable side row) and an audit row. 400 for an empty comment or unknown fields; 403 without the grant (Team Lead, Recruiter, HR); 404 for an application the caller cannot read; 409 `STALE_STATE` when `expectedVersion` differs (also for the loser of two simultaneous writes), `INVALID_TRANSITION` at any stage other than `SUBMITTED_TO_TL`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: moveApplicationBackSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    moveApplicationBack(ctx, params.applicationId, body, idempotencyKey),
);
