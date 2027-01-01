import { bonusPartOptionsSchema } from '@/lib/schemas/bonus-parts';
import { defineRoute } from '@/server/http/route';
import { listBonusPartOptions } from '@/server/services/bonus-parts';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/parts/options',
    operationId: 'listBonusPartOptions',
    permission: 'bonus.read',
    summary:
      'Positions, recipients and verticals that occur in the bonus parts the caller may read (BONUS-14, STAT-06). 404 without the grant',
    tags: ['Bonuses'],
    response: bonusPartOptionsSchema,
    errors: [404],
  },
  (ctx) => listBonusPartOptions(ctx),
);
