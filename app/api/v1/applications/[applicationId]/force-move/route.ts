import {
  applicationIdParamsSchema,
  applicationSchema,
  forceMoveApplicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { forceMoveApplication } from '@/server/services/application-force-move';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/force-move',
    operationId: 'forceMoveApplication',
    permission: 'application.read',
    requireGrant: 'application.force_move',
    idempotent: true,
    summary:
      'Force an application forward past stages (PIPE-02, D181, D297, ADR-031). Admin with two-factor only (401 `MFA_REQUIRED` at aal1). Forward targets only: `SUBMITTED_TO_TL`, `TL_INTERVIEW`, `POLYGRAPH`, `OFFER`; never to or from `PROBATION`; `OFFER` needs the newest attempt with a result to be a confirmed pass with its file. `comment` is required; `TL_INTERVIEW` also needs `scheduledAt` in the future, `meetUrl` and optionally `durationMinutes`. Writes `application.force_moved` and an audit row flagged as forced. 400 for a malformed body or a past time (`time_in_past`); 403 for every other role; 404 for an application the caller cannot read (also a deleted candidate); 409 `STALE_STATE`, `INVALID_TRANSITION`, `PROBATION_IMMUTABLE`, `POLYGRAPH_MANDATORY`, `VACANCY_ON_HOLD`, `VACANCY_NOT_OPEN`, `VACANCY_HAS_NO_TEAM_LEAD`, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: forceMoveApplicationSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    forceMoveApplication(ctx, params.applicationId, body, idempotencyKey),
);
