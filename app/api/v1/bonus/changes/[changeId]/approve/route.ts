import {
  bonusChangeIdParamsSchema,
  bonusChangeSchema,
  approveBonusChangeSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import { approveBonusChange } from '@/server/services/bonus-requests';

export const dynamic = 'force-dynamic';

export const POST = defineRoute(
  {
    method: 'POST',
    path: '/bonus/changes/{changeId}/approve',
    operationId: 'approveBonusChange',
    permission: 'bonus.amount.read',
    summary:
      'Approve a pending bonus request and apply it (BONUS-17, BONUS-18, D302; Admin with 2FA). `scheme` picks the scheme of a position that has none; 400 `scheme_required`, `SCHEME_NOT_ALLOWED`; 409 `BONUS_REQUEST_DECIDED`, `BONUS_REQUEST_STALE`, `BONUS_CHANGE_TOO_SOON` (`details.nextChangeOn`), `VACANCY_NOT_OPEN`, `POSITION_SCHEME_MISSING`',
    tags: ['Bonuses'],
    params: bonusChangeIdParamsSchema,
    body: approveBonusChangeSchema,
    response: bonusChangeSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params, body }) => approveBonusChange(ctx, params.changeId, body),
);
