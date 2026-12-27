import { z } from 'zod';
import { CALENDAR_ROW_CAP } from '../../lib/calendar-options';
import {
  INTERVIEW_KINDS,
  INTERVIEW_STATUSES,
} from '../../lib/interview-options';
import { POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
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
import { polygraphCalendarStatus } from '../domain/polygraph/state';
import { NotFoundError } from '../http/errors';
import { polygraphCalendar, staffCalendar } from '../integrations/calendar/ics';
import {
  calendarRowsQuery,
  findCalendarInterview,
  findCalendarPolygraph,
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

const headHrSchema = z.array(
  z.strictObject({ userId: z.uuid(), name: z.string() }),
);

const placeOf = (city: string | null, address: string | null) =>
  [city, address].filter(Boolean).join(', ') || null;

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
  add(
    row.interviewerId,
    row.interviewerName,
    row.kind === 'POLYGRAPH' ? 'HR' : 'TEAM_LEAD',
  );
  add(row.creatorId, row.creatorName, null);
  if (row.headHr)
    for (const head of headHrSchema.parse(JSON.parse(row.headHr)))
      add(head.userId, head.name, 'HEAD_HR');
  return [...people.values()];
}

function present(ctx: RequestContext, row: CalendarRow): CalendarEventItem {
  const { candidateName, startsAt, status } = row;
  if (candidateName === null || status === 'CANCELLED')
    throw new Error('Calendar row outside its scope');
  const shared = {
    applicationId: row.applicationId,
    candidateId: row.candidateId,
    candidateName,
    startsAt: startsAt.toISOString(),
    durationMinutes: row.durationMinutes,
    vacancy: {
      id: row.vacancyId,
      title: row.vacancyTitle,
      workFormat: row.workFormat,
    },
    vertical: { id: row.verticalId, name: row.verticalName },
    participants: participantsOf(row),
  };
  if (row.kind === 'POLYGRAPH')
    return {
      ...shared,
      polygraphId: row.eventId,
      kind: row.kind,
      status: polygraphCalendarStatus(z.enum(POLYGRAPH_STATUSES).parse(status)),
      reschedulePending: false,
      meetUrl: null,
      recruiterSummary: null,
      place: placeOf(row.city, row.address),
    };
  const interviewStatus = z
    .enum(INTERVIEW_STATUSES)
    .exclude(['CANCELLED'])
    .parse(status);
  return {
    ...shared,
    interviewId: row.eventId,
    kind: z.enum(INTERVIEW_KINDS).parse(row.kind),
    status: interviewStatus,
    reschedulePending: interviewStatus === 'RESCHEDULE_PENDING',
    meetUrl: row.meetUrl,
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

export async function polygraphCalendarFile(
  ctx: RequestContext,
  polygraphId: string,
): Promise<string> {
  const row = await findCalendarPolygraph(
    ctx.db,
    scopesOf(ctx),
    polygraphId.toLowerCase(),
  );
  if (!row || row.candidateName === null || row.startsAt === null)
    throw new NotFoundError();
  return polygraphCalendar({
    polygraphId: row.polygraphId,
    revision: row.rescheduledAt
      ? Math.floor(row.rescheduledAt.getTime() / 1000)
      : 0,
    startsAt: row.startsAt,
    place: placeOf(row.city, row.address),
    candidateName: row.candidateName,
    vacancyTitle: row.vacancyTitle,
    issuedAt: ctx.clock.now(),
  });
}
