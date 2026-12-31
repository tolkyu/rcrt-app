import { z } from 'zod';
import { kyivDate } from '@/lib/kyiv-date';
import { bonusPartExportQuerySchema } from '@/lib/schemas/bonus-parts';
import { defineRoute } from '@/server/http/route';
import { exportBonusParts } from '@/server/services/bonus-parts';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/bonus/parts/export',
    operationId: 'exportBonusParts',
    permission: 'bonus.read',
    summary:
      'Export all filtered bonus parts in the approved read scope (BONUS-13, STAT-07). UTF-8 BOM, semicolon, CRLF, formula-safe quoted fields; no card links. Audited; 400 TOO_MANY_ROWS above 10000 rows.',
    tags: ['Bonuses'],
    query: bonusPartExportQuerySchema,
    response: z.string(),
    download: {
      mediaType: 'text/csv',
      fileName: (ctx) => `bonuses-${kyivDate(ctx.clock.now())}.csv`,
    },
    errors: [404],
  },
  (ctx, { query }) => exportBonusParts(ctx, query),
);
