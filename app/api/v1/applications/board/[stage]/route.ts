import { z } from 'zod';
import {
  boardColumnQuerySchema,
  boardColumnSchema,
  boardStageSchema,
} from '@/lib/schemas/application-board';
import { defineRoute } from '@/server/http/route';
import { listBoardColumn } from '@/server/services/application-board';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/board/{stage}',
    operationId: 'listBoardColumn',
    permission: 'application.read',
    tags: ['Applications'],
    summary:
      'Read the next twenty visible cards, newest stage entry first; cursor is sealed to actor, grants, vertical, vacancy, mine and stage, with microsecond tie ordering; invalid cursor is 400',
    params: z.strictObject({ stage: boardStageSchema }),
    query: boardColumnQuerySchema,
    response: boardColumnSchema,
    errors: [404],
  },
  (ctx, { params, query }) => listBoardColumn(ctx, params.stage, query),
);
