import {
  bonusChangeIdParamsSchema,
  bonusChangeSchema,
  declineBonusChangeSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import { declineBonusChange } from '@/server/services/bonus-requests';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/changes/{changeId}/decline',
    operationId: 'declineBonusChange',
    permission: 'bonus.amount.read',
    summary:
      'Decline a pending bonus request with a comment; nothing changes (BONUS-17; Admin with 2FA). 409 `BONUS_REQUEST_DECIDED`',
    tags: ['Bonuses'],
    params: bonusChangeIdParamsSchema,
    body: declineBonusChangeSchema,
    response: bonusChangeSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params, body }) => declineBonusChange(ctx, params.changeId, body),
);
