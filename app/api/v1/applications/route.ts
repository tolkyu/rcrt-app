import {
  applicationSchema,
  createApplicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { createApplication } from '@/server/services/application-create';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications',
    operationId: 'createApplication',
    permission: 'application.read',
    requireGrant: 'application.create',
    idempotent: true,
    summary:
      'Add a candidate to a vacancy (CAND-03, transition T01): a new application at `NEW` with source `DIRECT`; Admin, Head Recruiter and Recruiter. The owner is the candidate sourcer when still an active Recruiter or Head Recruiter of the candidate vertical, else the candidate owner under the same rule; only when neither qualifies the caller names an eligible `ownerId` (400 `OWNER_NOT_ELIGIBLE` otherwise), and `ownerId` sent while a default exists is a 400 (D142, D148). 201 also for an idempotent replay; 404 for a candidate or vacancy the caller cannot read; 403 without a create grant; 409 `VACANCY_NOT_OPEN`, `CANDIDATE_VERTICAL_MISMATCH`, `ACTIVE_APPLICATION_IN_GROUP` (`details.vacancyId` only when the caller can read that vacancy), when the body carries `acknowledged` (also empty: the caller can confirm, D216), `TL_REJECTED_RECENTLY` (`details.rejectedOn`) and `ACTIVE_IN_OTHER_GROUP` until listed in it (`details.pending` holds the open warning codes, comma-separated), `IDEMPOTENCY_KEY_REUSED`, `STALE_STATE` when the candidate sourcer or owner changed while the request ran; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Applications'],
    body: createApplicationSchema,
    response: applicationSchema,
    successStatus: 201,
    errors: [403, 404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) =>
    createApplication(ctx, body, idempotencyKey),
);
