import {
  applicationIdParamsSchema,
  applicationSchema,
  undoApplicationCloseSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { undoApplicationClose } from '@/server/services/application-undo';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/undo-close',
    operationId: 'undoApplicationClose',
    permission: 'application.read',
    idempotent: true,
    summary:
      'Undo a rejection (PIPE-05, transition T29 `REJECTED → closed_from_stage`). Two paths: the person who declined as Team Lead (the Team Lead of the application, or on behalf the owning Recruiter, a Head Recruiter of the vertical or an Admin; for a rejection at the interview whoever holds `application.interview.reject`) within 5 s plus a 2 s grace of the decline, also after the hand-over finalizer ran; or a Head Recruiter of the vertical or an Admin within 7 Kyiv days of any non-system rejection that was not passed on to a next Team Lead. Restores the stage, clears `closed_*`, `closed_from_stage`, `tl_rejected_at`, `handover_*` and (after a decline) `tl_decided_at/by`, keeps `tl_decision`, re-opens the interview the rejection cancelled or, after a failed interview, completed, puts a restored `SUBMITTED_TO_TL` application with the current Team Lead of the vacancy and recomputes both reminder dates +2 and +4 working days from the undo day while the decision is pending. A restore to `POLYGRAPH` creates a new attempt for the HR of the cancelled one: city, address and time are kept when the time is still in the future (`SCHEDULED`), else `ASSIGNED`; an ineligible HR gives `UNASSIGNED`; a decided attempt stays. A restore to `OFFER` changes no attempt. The time window is judged when the request arrives. Allowed while the vacancy is `OPEN`, `ON_HOLD` or `FILLED`. Moves the stage counters, writes `application.stage_changed {via: UNDO_REJECT, window}` (the comment only in the purgeable side row), `application.handover_revoked` when the hand-over had run, and an audit row. 400 for unknown fields; 403 without a grant or for an actor who may not undo; 404 for an application the caller cannot read; 409 `STALE_STATE`, `INVALID_TRANSITION` (not rejected), `UNDO_WINDOW_EXPIRED`, `UNDO_NOT_AVAILABLE`, `PASSED_ON_TO_NEXT_TL`, `VACANCY_NOT_OPEN` (cancelled or deleted vacancy), `VACANCY_HAS_NO_TEAM_LEAD`, `ACTIVE_APPLICATION_IN_GROUP` (the candidate has another active application for the position), `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`. An idempotent replay answers 200 with the stored application',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: undoApplicationCloseSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    undoApplicationClose(ctx, params.applicationId, body, idempotencyKey),
);
