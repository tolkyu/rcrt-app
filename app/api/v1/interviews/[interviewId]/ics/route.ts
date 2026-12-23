import { z } from 'zod';
import { CALENDAR_FILE_NAME } from '@/lib/calendar-options';
import { interviewParamsSchema } from '@/lib/schemas/calendar';
import { defineRoute } from '@/server/http/route';
import { interviewCalendarFile } from '@/server/services/calendar';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/interviews/{interviewId}/ics',
    operationId: 'downloadInterviewCalendar',
    permission: 'application.read',
    tags: ['Calendar'],
    summary:
      'Calendar file of one interview the caller may read: candidate name, vacancy title, time and Meet link; 404 when the interview is cancelled or outside the caller scope',
    params: interviewParamsSchema,
    response: z.string(),
    download: { mediaType: 'text/calendar', fileName: CALENDAR_FILE_NAME },
    errors: [404],
  },
  (ctx, { params }) => interviewCalendarFile(ctx, params.interviewId),
);
