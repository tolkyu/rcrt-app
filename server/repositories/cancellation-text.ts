import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, candidate, interview } from '../db/schema';

export const liveApplicationWhere = (read: SQL, candidateReadable: SQL): SQL =>
  and(
    read,
    sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${candidateReadable})`,
  )!;

export async function findApplicationWriteAccess(
  db: DbExecutor,
  applicationId: string,
  scopes: { readonly read: SQL; readonly write: SQL },
) {
  const [row] = await db
    .select({ canWrite: sql<boolean>`coalesce(${scopes.write}, false)` })
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.read))
    .limit(1);
  return row ?? null;
}

export async function findLatestCancelledInterview(
  db: DbExecutor,
  applicationId: string,
  readable: SQL,
) {
  const [row] = await db
    .select({
      status: interview.status,
      startsAt: interview.scheduledAt,
      candidateName: candidate.fullName,
    })
    .from(interview)
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(
        eq(interview.applicationId, applicationId),
        eq(interview.kind, 'TL_INTERVIEW'),
        readable,
      ),
    )
    .orderBy(desc(interview.createdAt), desc(interview.id))
    .limit(1);
  return row ?? null;
}
