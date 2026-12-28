import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { OPEN_POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
import type { DbExecutor } from '../db';
import type { NewAttempt } from '../domain/polygraph/entry';
import {
  application,
  candidate,
  fileObject,
  polygraph,
  polygraphLocation,
  polygraphResult,
  vacancy,
} from '../db/schema';

export const openPolygraphStatusList = sql.raw(
  `(${OPEN_POLYGRAPH_STATUSES.map((status) => `'${status}'`).join(', ')})`,
);

const nextAttemptNo = (applicationId: string) =>
  sql`(select coalesce(max(${polygraph.attemptNo}), 0) + 1 from ${polygraph} where ${polygraph.applicationId} = ${applicationId})`;

export async function insertEnteredAttempt(
  db: DbExecutor,
  applicationId: string,
  attempt: NewAttempt,
  now: Date,
) {
  const [inserted] = await db
    .insert(polygraph)
    .values({
      ...attempt,
      applicationId,
      attemptNo: nextAttemptNo(applicationId),
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: polygraph.id, attemptNo: polygraph.attemptNo });
  return inserted!;
}

export async function findLatestAttemptHr(
  db: DbExecutor,
  applicationId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ hrUserId: polygraph.hrUserId })
    .from(polygraph)
    .where(eq(polygraph.applicationId, applicationId))
    .orderBy(desc(polygraph.attemptNo))
    .limit(1);
  return row?.hrUserId ?? null;
}

export async function insertUnassignedAttempt(
  db: DbExecutor,
  applicationId: string,
  now: Date,
) {
  await db
    .insert(polygraph)
    .values({
      applicationId,
      attemptNo: nextAttemptNo(applicationId),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

export async function insertRetakeAttempt(
  db: DbExecutor,
  row: {
    readonly applicationId: string;
    readonly attemptNo: number;
    readonly hrUserId: string;
    readonly now: Date;
  },
): Promise<string> {
  const [inserted] = await db
    .insert(polygraph)
    .values({
      applicationId: row.applicationId,
      attemptNo: row.attemptNo,
      status: 'ASSIGNED',
      hrUserId: row.hrUserId,
      createdAt: row.now,
      updatedAt: row.now,
    })
    .returning({ id: polygraph.id });
  return inserted!.id;
}

export async function findLatestResult(db: DbExecutor, polygraphId: string) {
  const [row] = await db
    .select({
      id: polygraphResult.id,
      outcome: polygraphResult.outcome,
      fileId: polygraphResult.fileId,
      returnedAt: polygraphResult.returnedAt,
    })
    .from(polygraphResult)
    .where(eq(polygraphResult.polygraphId, polygraphId))
    .orderBy(desc(polygraphResult.revisionNo))
    .limit(1);
  return row ?? null;
}

export type LatestResult = NonNullable<
  Awaited<ReturnType<typeof findLatestResult>>
>;

export async function markResultReturned(
  db: DbExecutor,
  resultId: string,
  values: {
    readonly returnedBy: string;
    readonly returnedAt: Date;
    readonly returnComment: string;
  },
) {
  await db
    .update(polygraphResult)
    .set(values)
    .where(eq(polygraphResult.id, resultId));
}

export const provenPolygraphSql = (applicationId: SQL) =>
  sql<boolean>`coalesce((select p.status = 'PASSED' and exists (select 1 from ${fileObject} f where f.id = r.file_id and f.status = 'READY' and f.storage_deleted_at is null) from ${polygraph} p join lateral (select pr.file_id from ${polygraphResult} pr where pr.polygraph_id = p.id order by pr.revision_no desc limit 1) r on true where p.application_id = ${applicationId} order by p.attempt_no desc limit 1), false)`;

export async function isPolygraphProven(
  db: DbExecutor,
  applicationId: string,
): Promise<boolean> {
  const rows = await db.execute<{ proven: boolean }>(
    sql`select ${provenPolygraphSql(sql`${applicationId}::uuid`)} as proven`,
  );
  return rows[0]?.proven === true;
}

export const liveCandidateWhere = (): SQL =>
  sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${candidate.deletedAt} is null and ${candidate.mergedIntoId} is null and ${candidate.purgedAt} is null)`;

export const liveApplicationWhere = (): SQL =>
  sql`${liveCandidateWhere()} and exists (select 1 from ${vacancy} where ${vacancy.id} = ${application.vacancyId} and ${vacancy.deletedAt} is null)`;

export async function lockLatestAttempt(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      id: polygraph.id,
      attemptNo: polygraph.attemptNo,
      status: polygraph.status,
      hrUserId: polygraph.hrUserId,
      locationId: polygraph.locationId,
      city: polygraph.city,
      address: polygraph.address,
      directions: polygraph.directions,
      scheduledAt: polygraph.scheduledAt,
      cancelledAt: polygraph.cancelledAt,
    })
    .from(polygraph)
    .where(eq(polygraph.applicationId, applicationId))
    .orderBy(desc(polygraph.attemptNo))
    .limit(1)
    .for('update');
  return row ?? null;
}

export type LockedAttempt = NonNullable<
  Awaited<ReturnType<typeof lockLatestAttempt>>
>;

export async function updateAttempt(
  db: DbExecutor,
  id: string,
  values: Partial<
    Pick<
      typeof polygraph.$inferInsert,
      | 'status'
      | 'hrUserId'
      | 'locationId'
      | 'city'
      | 'address'
      | 'directions'
      | 'scheduledAt'
      | 'rescheduledAt'
      | 'noShowComment'
      | 'reviewedBy'
      | 'reviewedAt'
      | 'reviewComment'
      | 'cancelledAt'
    >
  >,
  now: Date,
) {
  await db
    .update(polygraph)
    .set({ ...values, updatedAt: now })
    .where(eq(polygraph.id, id));
}

export async function findLocation(db: DbExecutor, id: string) {
  const [row] = await db
    .select({
      city: polygraphLocation.city,
      address: polygraphLocation.address,
      directions: polygraphLocation.directions,
      isActive: polygraphLocation.isActive,
    })
    .from(polygraphLocation)
    .where(eq(polygraphLocation.id, id))
    .limit(1);
  return row ?? null;
}

export async function findApplicationVertical(
  db: DbExecutor,
  applicationId: string,
  scopes: { readonly read: SQL; readonly write: SQL },
) {
  const [row] = await db
    .select({
      verticalId: application.verticalId,
      canWrite: sql<boolean>`coalesce(${scopes.write}, false)`,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.read))
    .limit(1);
  return row ?? null;
}
