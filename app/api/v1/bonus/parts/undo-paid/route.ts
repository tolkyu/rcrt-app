import {
  undoBonusPaidSchema,
  bonusPayoutResultSchema,
} from '@/lib/schemas/bonus-payout';
import { defineRoute } from '@/server/http/route';
import { assertBonusWriteRight } from '@/server/services/shared/bonus-change';
import { undoBonusPaid } from '@/server/services/bonus-payout';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/parts/undo-paid',
    operationId: 'undoBonusPaid',
    permission: 'bonus.read',
    beforeBody: (auth) => assertBonusWriteRight(auth, 'bonus.mark_paid'),
    summary:
      'Mark earned bonus parts paid or undo a paid mark (BONUS-13, STAT-08, D308). Admin and Finance with 2FA; 1?200 unique parts, all or nothing. 403 SELF_BENEFIT_FORBIDDEN; 409 INVALID_TRANSITION or IDEMPOTENCY_KEY_REUSED. The month defaults to Kyiv current month, cannot precede earning or exceed next month; undo requires a reason. Replays return the original rows.',
    tags: ['Bonuses'],
    body: undoBonusPaidSchema,
    response: bonusPayoutResultSchema,
    idempotent: true,
    errors: [403, 404, 409],
  },
  (ctx, { body, idempotencyKey }) => undoBonusPaid(ctx, body, idempotencyKey),
);
