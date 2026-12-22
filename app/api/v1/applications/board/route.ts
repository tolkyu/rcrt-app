import {
  applicationBoardSchema,
  boardQuerySchema,
} from '@/lib/schemas/application-board';
import { defineRoute } from '@/server/http/route';
import { listApplicationBoard } from '@/server/services/application-board';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/board',
    operationId: 'listApplicationBoard',
    permission: 'application.read',
    tags: ['Applications'],
    summary:
      'Read scoped active application columns in one vertical, twenty cards per column and visible counts capped at 1000; no contacts',
    query: boardQuerySchema,
    response: applicationBoardSchema,
    errors: [404],
  },
  (ctx, { query }) => listApplicationBoard(ctx, query),
);
