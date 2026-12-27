import { z } from 'zod';
import { POLYGRAPH_CALENDAR_FILE_NAME } from '@/lib/calendar-options';
import { polygraphParamsSchema } from '@/lib/schemas/calendar';
import { defineRoute } from '@/server/http/route';
import { polygraphCalendarFile } from '@/server/services/calendar';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/polygraphs/{polygraphId}/ics',
    operationId: 'downloadPolygraphCalendar',
    permission: 'application.read',
    tags: ['Calendar'],
    summary:
      'Calendar file of one scheduled or finished polygraph session the caller may read: candidate name, vacancy title, time, city and address; 404 when the attempt is cancelled, has no session or is outside the caller scope',
    params: polygraphParamsSchema,
    response: z.string(),
    download: {
      mediaType: 'text/calendar',
      fileName: POLYGRAPH_CALENDAR_FILE_NAME,
    },
    errors: [404],
  },
  (ctx, { params }) => polygraphCalendarFile(ctx, params.polygraphId),
);
