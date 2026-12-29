import {
  bonusPositionListQuerySchema,
  bonusPositionListSchema,
} from '@/lib/schemas/bonus';
import { defineRoute } from '@/server/http/route';
import { listPositionBonuses } from '@/server/services/bonus';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/positions',
    operationId: 'listBonusPositions',
    permission: 'bonus.amount.read',
    requireGrant: ['bonus.amount.decide', 'bonus.amount.request'],
    summary:
      'Bonus amount and scheme of every position: Admin all verticals, Head Recruiter the own vertical (BONUS-01, D302). 403 for a Recruiter, 404 without any bonus grant',
    tags: ['Bonuses'],
    query: bonusPositionListQuerySchema,
    response: bonusPositionListSchema,
    errors: [403, 404],
  },
  (ctx, { query }) => listPositionBonuses(ctx, query),
);
