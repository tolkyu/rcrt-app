import { CALENDAR_ROW_CAP } from '../../lib/calendar-options';
import type {
  Calendar,
  CalendarEventItem,
  CalendarParticipant,
  CalendarQuery,
} from '../../lib/schemas/calendar';
import { readsScreening } from '../authz/application-screening';
import { requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  candidateRowReadWhere,
} from '../authz/candidate-scope';
import type { RequestContext } from '../context/request-context';
import { NotFoundError } from '../http/errors';
import { staffCalendar } from '../integrations/calendar/ics';
import {
  calendarRowsQuery,
  findCalendarInterview,
  type CalendarRow,
  type CalendarScopes,
} from '../repositories/calendar';

function scopesOf(ctx: RequestContext): CalendarScopes {
  requirePermission(ctx.auth, 'application.read');
  return {
    application: applicationReadWhere(ctx.auth),
    candidate: candidateRowReadWhere(ctx.auth),
    summary: readsScreening(ctx.auth),
  };
}

function participantsOf(row: CalendarRow): CalendarParticipant[] {
  const people = new Map<string, CalendarParticipant>();
  const add = (
    userId: string | null,
    name: string | null,
    role: CalendarParticipant['role'],
  ) => {
    if (!userId || name === null || people.has(userId)) return;
    people.set(userId, {
      userId,
      name,
      role,
      organiser: userId === row.creatorId,
    });
  };
  add(row.ownerId, row.ownerName, 'RECRUITER');
  add(row.interviewerId, row.interviewerName, 'TEAM_LEAD');
  add(row.creatorId, row.creatorName, null);
  return [...people.values()];
}

function present(ctx: RequestContext, row: CalendarRow): CalendarEventItem {
  if (row.status === 'CANCELLED' || row.candidateName === null)
    throw new Error('Calendar row outside its scope');
  return {
    interviewId: row.interviewId,
    applicationId: row.applicationId,
    candidateId: row.candidateId,
    candidateName: row.candidateName,
    kind: row.kind,
    status: row.status,
    reschedulePending: row.status === 'RESCHEDULE_PENDING',
    startsAt: row.startsAt.toISOString(),
    durationMinutes: row.durationMinutes,
    meetUrl: row.meetUrl,
    vacancy: {
      id: row.vacancyId,
      title: row.vacancyTitle,
      workFormat: row.workFormat,
    },
    vertical: { id: row.verticalId, name: row.verticalName },
    participants: participantsOf(row),
    recruiterSummary: readsScreening(ctx.auth, row.maxStageReached)
      ? row.summary
      : null,
  };
}

export async function listCalendar(
  ctx: RequestContext,
  query: CalendarQuery,
): Promise<Calendar> {
  const rows = await calendarRowsQuery(ctx.db, scopesOf(ctx), query);
  return {
    items: rows.slice(0, CALENDAR_ROW_CAP).map((row) => present(ctx, row)),
    truncated: rows.length > CALENDAR_ROW_CAP,
  };
}

export async function interviewCalendarFile(
  ctx: RequestContext,
  interviewId: string,
): Promise<string> {
  const row = await findCalendarInterview(
    ctx.db,
    scopesOf(ctx),
    interviewId.toLowerCase(),
  );
  if (!row || row.candidateName === null) throw new NotFoundError();
  return staffCalendar({
    ...row,
    candidateName: row.candidateName,
    issuedAt: ctx.clock.now(),
  });
}
