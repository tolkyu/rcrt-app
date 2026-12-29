import {
  bonusChangeIdParamsSchema,
  bonusChangeSchema,
  withdrawBonusChangeSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import { withdrawBonusChange } from '@/server/services/bonus-requests';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/changes/{changeId}/withdraw',
    operationId: 'withdrawBonusChange',
    permission: 'bonus.amount.read',
    summary:
      'Withdraw the own pending bonus request (BONUS-17, Q-294). 403 for anyone but the author; 409 `BONUS_REQUEST_DECIDED`',
    tags: ['Bonuses'],
    params: bonusChangeIdParamsSchema,
    body: withdrawBonusChangeSchema,
    response: bonusChangeSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params }) => withdrawBonusChange(ctx, params.changeId),
);
