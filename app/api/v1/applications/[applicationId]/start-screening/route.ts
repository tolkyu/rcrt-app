import {
  applicationIdParamsSchema,
  applicationSchema,
  startScreeningSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { startScreening } from '@/server/services/application-transition-screening';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/start-screening',
    operationId: 'startScreening',
    permission: 'application.read',
    requireGrant: 'application.move.in_work',
    idempotent: true,
    summary:
      'Start screening (PIPE-01, transition T04 `NEW → IN_WORK`): Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Stores the call time (and an optional Meet link) as a `SCREENING` interview, moves the vacancy stage counters in the same transaction, bumps `version` and writes `application.stage_changed {via: START_SCREENING}`, `interview.scheduled` and an audit row. 400 for a malformed body or Meet link; 403 without the grant or for a reader who is not the owner (a Team Lead always gets 403); 404 for an application the caller cannot read; 409 `STALE_STATE` when `expectedVersion` differs or the candidate or vacancy changed, `INVALID_TRANSITION` at any stage other than `NEW`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: startScreeningSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    startScreening(ctx, params.applicationId, body, idempotencyKey),
);
