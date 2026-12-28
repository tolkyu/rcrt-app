import { myTasksSchema } from '@/lib/schemas/tasks';
import { defineRoute } from '@/server/http/route';
import { listMyTasks } from '@/server/services/tasks';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/me/tasks',
    operationId: 'listMyTasks',
    permission: 'application.read',
    summary:
      'Open tasks derived from application state for the caller: Team Lead decisions and recorded decisions, own screenings and handovers, silent Team Leads for Head Recruiter and Admin (D196); Team Lead interview tasks for the owner, the Team Lead and the Head Recruiter of repeated reschedule requests (D200); applications with a mention of the caller in a comment within 3 Kyiv days (D233); offer steps at the «Офер» stage for Head HR and HR, without amounts or dates (ADR-029)',
    tags: ['Tasks'],
    response: myTasksSchema,
    errors: [404],
  },
  (ctx) => listMyTasks(ctx),
);
