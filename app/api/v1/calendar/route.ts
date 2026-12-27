import { calendarQuerySchema, calendarSchema } from '@/lib/schemas/calendar';
import { defineRoute } from '@/server/http/route';
import { listCalendar } from '@/server/services/calendar';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/calendar',
    operationId: 'listCalendar',
    permission: 'application.read',
    tags: ['Calendar'],
    summary:
      'Screening calls, Team Lead interviews and polygraph sessions of the applications the caller may read, for at most 42 Europe/Kyiv days, at most 500 rows ordered by start; cancelled events and deleted candidates are not returned; no contacts, salary, feedback or comments',
    query: calendarQuerySchema,
    response: calendarSchema,
    errors: [404],
  },
  (ctx, { query }) => listCalendar(ctx, query),
);
