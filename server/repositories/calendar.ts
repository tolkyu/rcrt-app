import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import { CALENDAR_ROW_CAP } from '../../lib/calendar-options';
import { stageOrdinal } from '../authz/types';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  candidate,
  interview,
  vacancy,
  vertical,
} from '../db/schema';
import { latestSummary } from './tasks';

const SUMMARY_RANK = stageOrdinal('SUBMITTED_TO_TL') + 1;

export interface CalendarScopes {
  readonly application: SQL;
  readonly candidate: SQL;
  readonly summary: boolean;
}

const visible = (scopes: CalendarScopes) =>
  and(
    sql`${interview.status} <> 'CANCELLED'`,
    scopes.application,
    scopes.candidate,
    sql`${vacancyColumn<Date>(vacancy.deletedAt)} is null`,
  );

const vacancyColumn = <T>(column: AnyPgColumn) =>
  sql<T>`(select ${column} from ${vacancy} where ${vacancy.id} = ${application.vacancyId})`;

const userName = (id: AnyPgColumn) =>
  sql<
    string | null
  >`(select ${appUser.fullName} from ${appUser} where ${appUser.id} = ${id})`;

export function calendarRowsQuery(
  db: DbExecutor,
  scopes: CalendarScopes,
  range: { readonly from: string; readonly to: string },
) {
  return db
    .select({
      interviewId: interview.id,
      applicationId: interview.applicationId,
      candidateId: application.candidateId,
      candidateName: candidate.fullName,
      kind: interview.kind,
      status: interview.status,
      startsAt: interview.scheduledAt,
      durationMinutes: interview.durationMinutes,
      meetUrl: interview.meetUrl,
      vacancyId: application.vacancyId,
      vacancyTitle: vacancyColumn<string>(vacancy.title),
      workFormat: vacancyColumn<'REMOTE' | 'OFFICE' | 'HYBRID' | null>(
        vacancy.workFormat,
      ),
      verticalId: application.verticalId,
      verticalName: sql<string>`(select ${vertical.name} from ${vertical} where ${vertical.id} = ${application.verticalId})`,
      maxStageReached: application.maxStageReached,
      ownerId: application.ownerId,
      ownerName: userName(application.ownerId),
      interviewerId: sql<
        string | null
      >`case when ${interview.kind} = 'TL_INTERVIEW' then ${interview.interviewerId} end`,
      interviewerName: userName(interview.interviewerId),
      creatorId: interview.createdBy,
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
      and(
        visible(scopes),
        sql`${interview.scheduledAt} >= (${range.from}::date::timestamp at time zone 'Europe/Kyiv')`,
        sql`${interview.scheduledAt} < ((${range.to}::date + 1)::timestamp at time zone 'Europe/Kyiv')`,
      ),
    )
    .orderBy(asc(interview.scheduledAt), asc(interview.id))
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
    .where(and(eq(interview.id, interviewId), visible(scopes)));
  return row ?? null;
}
