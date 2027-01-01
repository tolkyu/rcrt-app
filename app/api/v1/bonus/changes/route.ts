import {
  bonusChangeListQuerySchema,
  bonusChangeListSchema,
  bonusChangeSchema,
  createBonusChangeSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import {
  assertMayChangeBonusTarget,
  changeBonus,
} from '@/server/services/bonus';
import { listBonusChangeRequests } from '@/server/services/bonus-requests';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/changes',
    operationId: 'createBonusChange',
    permission: 'bonus.amount.read',
    idempotent: true,
    beforeBody: assertMayChangeBonusTarget,
    summary:
      'Change the bonus of a position or of one vacancy (BONUS-01, BONUS-16..18, D302, D317). An Admin with 2FA changes it at once (`APPROVED`, an open request becomes `SUPERSEDED`); a Head Recruiter files a `PENDING` request without a scheme (400 `SCHEME_NOT_ALLOWED`, 409 `BONUS_REQUEST_PENDING`). `REMOVE` keeps the scheme of a position; `INHERIT` returns a vacancy to the position amount. A vacancy changes while `OPEN` or `ON_HOLD`, once per 2 calendar months, with a 24-hour correction. 201 also for an idempotent replay; 400 `scheme_required`; 409 `STALE_STATE` when `expected` differs from the stored values, `NOTHING_CHANGED`, `VACANCY_NOT_OPEN`, `POSITION_SCHEME_MISSING`, `BONUS_CHANGE_TOO_SOON` (`details.nextChangeOn`), `IDEMPOTENCY_KEY_REUSED`',
    tags: ['Bonuses'],
    body: createBonusChangeSchema,
    response: bonusChangeSchema,
    successStatus: 201,
    errors: [403, 404, 409],
  },
  (ctx, { body, idempotencyKey }) => changeBonus(ctx, body, idempotencyKey),
);

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/changes',
    operationId: 'listBonusChanges',
    permission: 'bonus.amount.read',
    requireGrant: ['bonus.amount.decide', 'bonus.amount.request'],
    summary:
      'Bonus changes and requests, newest first: Admin all verticals, Head Recruiter the own vertical (BONUS-17, D302). 403 for a Recruiter, 404 without any bonus grant',
    tags: ['Bonuses'],
    query: bonusChangeListQuerySchema,
    response: bonusChangeListSchema,
    errors: [403, 404],
  },
  (ctx, { query }) => listBonusChangeRequests(ctx, query),
);
