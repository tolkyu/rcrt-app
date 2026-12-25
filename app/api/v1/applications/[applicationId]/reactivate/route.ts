import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { reactivateApplicationSchema } from '@/lib/schemas/reactivate';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';
import { reactivateApplication } from '@/server/services/application-reactivate';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/reactivate',
    operationId: 'reactivateApplication',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.reactivate'),
    idempotent: true,
    summary:
      '«Повернути в роботу» (ROUTE-11, transition T03): from a `REJECTED`, `WITHDRAWN` or `PROBATION_FAILED` application a new one starts at `NEW`, linked by `reactivatedFromApplicationId`; the old one keeps its history and loses only an open hand-over offer. The body names either a `vacancyId` (source `DIRECT`, the same rules as adding to a vacancy) or a `positionId` with the `expectedVacancyId` that priority routing chose, the source vacancy never being chosen (source `POSITION`). Admin, Head Recruiter and the owner; 404 for everyone else, for a source the caller cannot return and for an unreadable vacancy; 403 for a vacancy the caller may not add to; 409 `INVALID_TRANSITION`, `STALE_STATE`, `ACTIVE_APPLICATION_IN_GROUP`, `VACANCY_NOT_OPEN`, `CANDIDATE_VERTICAL_MISMATCH`, `ROUTING_NO_VACANCY`, `ROUTING_CHOICE_CHANGED` (`details` holds the new choice), `TL_REJECTED_RECENTLY` (`details.rejectedOn`) and `ACTIVE_IN_OTHER_GROUP` until listed in `acknowledged` (D216; `details.pending` holds the open warning codes, comma-separated), `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    body: reactivateApplicationSchema,
    response: applicationSchema,
    successStatus: 201,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    reactivateApplication(ctx, params.applicationId, body, idempotencyKey),
);
