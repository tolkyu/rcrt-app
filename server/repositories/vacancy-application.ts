import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { VacancyApplicationState } from '../../lib/schemas/vacancy-application';
import { vacancyApplicationStateWhere } from '../authz/candidate-scope';
import type { DbExecutor } from '../db';
import { appUser, application, candidate } from '../db/schema';
import type { ApplicationCursorPosition } from '../security/candidate-cursor';

export async function listVacancyApplications(
  db: DbExecutor,
  args: {
    readonly vacancyId: string;
    readonly scope: SQL;
    readonly candidateReadable: SQL;
    readonly state: VacancyApplicationState;
    readonly cursor: ApplicationCursorPosition | null;
    readonly limit: number;
  },
) {
  const { vacancyId, scope, candidateReadable, state, cursor, limit } = args;
  return db
    .select({
      id: application.id,
      stage: application.stage,
      stageEnteredAt: application.stageEnteredAt,
      lastActivityAt: application.lastActivityAt,
      cursorTime: sql<string>`to_char(${application.lastActivityAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      candidate: {
        id: sql<
          string | null
        >`case when ${candidateReadable} then ${candidate.id} else null end`,
        number: sql<string>`${candidate.publicNo}::text`,
        fullName: sql<
          string | null
        >`case when ${candidate.deletedAt} is not null or ${candidate.purgedAt} is not null or ${candidate.mergedIntoId} is not null then null else ${candidate.fullName} end`,
      },
      owner: {
        id: appUser.id,
        fullName: appUser.fullName,
        isActive: appUser.isActive,
      },
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(appUser, eq(appUser.id, application.ownerId))
    .where(
      and(
        eq(application.vacancyId, vacancyId),
        vacancyApplicationStateWhere(state),
        scope,
        cursor
          ? sql`(${application.lastActivityAt}, ${application.id}) < (${cursor.lastActivityAt}::text::timestamptz, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(application.lastActivityAt), desc(application.id))
    .limit(limit);
}

export type VacancyApplicationRow = Awaited<
  ReturnType<typeof listVacancyApplications>
>[number];
