import {
  bonusChangeSchema,
  createBonusChangeSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import { changeBonus } from '@/server/services/bonus';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/changes',
    operationId: 'createBonusChange',
    permission: 'bonus.amount.read',
    requireGrant: 'settings.bonus_schemes.manage',
    idempotent: true,
    summary:
      'Change the bonus of a position at once (BONUS-01, BONUS-17, BONUS-18; Admin with 2FA). `REMOVE` keeps the scheme. 201 also for an idempotent replay; 400 `scheme_required`; 409 `STALE_STATE` when `expected` differs from the stored values, `NOTHING_CHANGED`, `IDEMPOTENCY_KEY_REUSED`',
    tags: ['Bonuses'],
    body: createBonusChangeSchema,
    response: bonusChangeSchema,
    successStatus: 201,
    errors: [403, 404, 409],
  },
  (ctx, { body, idempotencyKey }) => changeBonus(ctx, body, idempotencyKey),
);
