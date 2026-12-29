import {
  bonusPartListQuerySchema,
  bonusPartListSchema,
} from '@/lib/schemas/bonus-parts';
import { defineRoute } from '@/server/http/route';
import { listBonusPartsFor } from '@/server/services/bonus-parts';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/parts',
    operationId: 'listBonusParts',
    permission: 'bonus.read',
    summary:
      'Bonus parts with totals per state (BONUS-14, BONUS-20, STAT-06): a Recruiter the own parts, a Head Recruiter the vertical, Admin and Finance (2FA) all. 404 without the grant, and for another `recipientId` when only own parts are readable',
    tags: ['Bonuses'],
    query: bonusPartListQuerySchema,
    response: bonusPartListSchema,
    errors: [404],
  },
  (ctx, { query }) => listBonusPartsFor(ctx, query),
);
