import { and, eq, sql, type SQL } from 'drizzle-orm';
import { CALENDAR_ROW_CAP } from '../../lib/calendar-options';
import type { INTERVIEW_STATUSES } from '../../lib/interview-options';
import { POLYGRAPH_DURATION_MINUTES } from '../../lib/polygraph-options';
import type { CalendarEventItem } from '../../lib/schemas/calendar';
import type { PolygraphStatus } from '../domain/polygraph/attempt';
import { stageOrdinal } from '../authz/types';
import { unionAll, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  candidate,
  interview,
  polygraph,
  vacancy,
  vertical,
} from '../db/schema';
import { latestSummary } from './tasks';

type RowStatus = (typeof INTERVIEW_STATUSES)[number] | PolygraphStatus;

const SUMMARY_RANK = stageOrdinal('SUBMITTED_TO_TL') + 1;

export interface CalendarScopes {
  readonly application: SQL;
  readonly candidate: SQL;
  readonly summary: boolean;
}

const inScope = (scopes: CalendarScopes) =>
  and(
    scopes.application,
    scopes.candidate,
    sql`${vacancyColumn<Date>(vacancy.deletedAt)} is null`,
  );

const visibleInterview = (scopes: CalendarScopes) =>
  and(sql`${interview.status} <> 'CANCELLED'`, inScope(scopes));

const visiblePolygraph = (scopes: CalendarScopes) =>
  and(
    sql`${polygraph.status} <> 'CANCELLED'`,
    sql`${polygraph.status} not in ('UNASSIGNED', 'ASSIGNED')`,
    inScope(scopes),
  );

interface DayRange {
  readonly from: string;
  readonly to: string;
}

const inKyivDays = (column: AnyPgColumn, { from, to }: DayRange) =>
  and(
    sql`${column} >= (${from}::date::timestamp at time zone 'Europe/Kyiv')`,
    sql`${column} < ((${to}::date + 1)::timestamp at time zone 'Europe/Kyiv')`,
  );

const vacancyColumn = <T>(column: AnyPgColumn) =>
  sql<T>`(select ${column} from ${vacancy} where ${vacancy.id} = ${application.vacancyId})`;

const userName = (id: AnyPgColumn) =>
  sql<
    string | null
  >`(select ${appUser.fullName} from ${appUser} where ${appUser.id} = ${id})`;

const sharedColumns = {
  applicationId: application.id,
  candidateId: application.candidateId,
  candidateName: candidate.fullName,
};

const applicationColumns = {
  vacancyId: application.vacancyId,
  vacancyTitle: vacancyColumn<string>(vacancy.title),
  workFormat: vacancyColumn<'REMOTE' | 'OFFICE' | 'HYBRID' | null>(
    vacancy.workFormat,
  ),
  verticalId: application.verticalId,
  verticalName: sql<string>`(select ${vertical.name} from ${vertical} where ${vertical.id} = ${application.verticalId})`,
  maxStageReached: application.maxStageReached,
};

export function calendarRowsQuery(
  db: DbExecutor,
  scopes: CalendarScopes,
  range: DayRange,
) {
  const interviews = db
    .select({
      eventId: sql<string>`${interview.id}`.as('event_id'),
      ...sharedColumns,
      kind: sql<CalendarEventItem['kind']>`${interview.kind}`,
      status: sql<RowStatus>`${interview.status}`,
      startsAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      meetUrl: interview.meetUrl,
      city: sql<string | null>`null::text`,
      address: sql<string | null>`null::text`,
      ...applicationColumns,
      ownerId: sql<string | null>`${application.ownerId}`,
      ownerName: userName(application.ownerId),
      interviewerId: sql<
        string | null
      >`case when ${interview.kind} = 'TL_INTERVIEW' then ${interview.interviewerId} end`,
      interviewerName: userName(interview.interviewerId),
      creatorId: sql<string | null>`${interview.createdBy}`,
      creatorName: userName(interview.createdBy),
      summary: scopes.summary
        ? sql<
            string | null
          >`case when ${application.maxStageReached} >= ${sql.raw(String(SUMMARY_RANK))} then ${latestSummary} end`
        : sql<string | null>`null::text`,
    })
    .from(interview)
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(visibleInterview(scopes), inKyivDays(interview.scheduledAt, range)),
    );
  const sessions = db
    .select({
      eventId: sql<string>`${polygraph.id}`.as('event_id'),
      ...sharedColumns,
      kind: sql<CalendarEventItem['kind']>`'POLYGRAPH'`,
      status: sql<RowStatus>`${polygraph.status}`,
      startsAt: sql<Date>`${polygraph.scheduledAt}`,
      durationMinutes: sql<number>`${sql.raw(String(POLYGRAPH_DURATION_MINUTES))}`,
      meetUrl: sql<string | null>`null::text`,
      city: polygraph.city,
      address: polygraph.address,
      ...applicationColumns,
      ownerId: sql<string | null>`null::uuid`,
      ownerName: sql<string | null>`null::text`,
      interviewerId: sql<string | null>`${polygraph.hrUserId}`,
      interviewerName: userName(polygraph.hrUserId),
      creatorId: sql<string | null>`null::uuid`,
      creatorName: sql<string | null>`null::text`,
      summary: sql<string | null>`null::text`,
    })
    .from(polygraph)
    .innerJoin(application, eq(application.id, polygraph.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(visiblePolygraph(scopes), inKyivDays(polygraph.scheduledAt, range)),
    );
  return unionAll(interviews, sessions)
    .orderBy(sql`"scheduled_at"`, sql`"event_id"`)
    .limit(CALENDAR_ROW_CAP + 1);
}

export type CalendarRow = Awaited<ReturnType<typeof calendarRowsQuery>>[number];

export async function findCalendarInterview(
  db: DbExecutor,
  scopes: CalendarScopes,
  interviewId: string,
) {
  const [row] = await db
    .select({
      interviewId: interview.id,
      revision: interview.scheduleRevision,
      startsAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      meetUrl: interview.meetUrl,
      candidateName: candidate.fullName,
      vacancyTitle: vacancyColumn<string>(vacancy.title),
    })
    .from(interview)
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(and(eq(interview.id, interviewId), visibleInterview(scopes)));
  return row ?? null;
}

export async function findCalendarPolygraph(
  db: DbExecutor,
  scopes: CalendarScopes,
  polygraphId: string,
) {
  const [row] = await db
    .select({
      polygraphId: polygraph.id,
      startsAt: polygraph.scheduledAt,
      rescheduledAt: polygraph.rescheduledAt,
      city: polygraph.city,
      address: polygraph.address,
      candidateName: candidate.fullName,
      vacancyTitle: vacancyColumn<string>(vacancy.title),
    })
    .from(polygraph)
    .innerJoin(application, eq(application.id, polygraph.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(and(eq(polygraph.id, polygraphId), visiblePolygraph(scopes)));
  return row ?? null;
}
