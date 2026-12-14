import {
  reassignApplicationOwnersSchema,
  reassignedApplicationsSchema,
} from '@/lib/schemas/open-applications';
import { defineRoute } from '@/server/http/route';
import { reassignApplicationOwners } from '@/server/services/application-reassign';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/reassign-owner',
    operationId: 'reassignApplicationOwners',
    permission: 'application.read',
    requireGrant: 'application.reassign_owner',
    idempotent: true,
    summary:
      'Change the responsible recruiter of 1 to 50 active applications in one transaction (ROLE-06, D24, D43). Only `owner_id` changes, never `sourcer_id` (BONUS-05); each application gets version +1, `application.owner_reassigned {from, to}` and an audit row, the reason is kept in the purgeable side row. 403 without the grant, outside the covered vertical, or `SELF_BENEFIT_FORBIDDEN` when the caller is the owner, the sourcer or the new owner; 404 for an application the caller cannot read; 400 `OWNER_NOT_ELIGIBLE` for a replacement who is not an active, activated Recruiter or Head Recruiter of the application vertical; 409 `STALE_STATE`, `INVALID_TRANSITION` for a closed application, `IDEMPOTENCY_KEY_REUSED`; 429 `RATE_LIMITED`',
    tags: ['Applications'],
    body: reassignApplicationOwnersSchema,
    response: reassignedApplicationsSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { body, idempotencyKey }) =>
    reassignApplicationOwners(ctx, body, idempotencyKey),
);
