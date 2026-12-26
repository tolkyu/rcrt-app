import { and, desc, eq, notExists, sql, type SQL } from 'drizzle-orm';
import {
  POLYGRAPH_FILE_MIME,
  POLYGRAPH_FILE_NAME,
} from '../../lib/polygraph-options';
import { fileStorageKey } from '../../lib/file-content';
import type { DbExecutor } from '../db';
import {
  application,
  fileObject,
  polygraph,
  polygraphResult,
} from '../db/schema';

export async function findResultUploadTarget(
  db: DbExecutor,
  applicationId: string,
  scopes: { readonly read: SQL; readonly write: SQL },
) {
  const [row] = await db
    .select({
      verticalId: application.verticalId,
      candidateId: application.candidateId,
      stage: application.stage,
      canWrite: sql<boolean>`coalesce(${scopes.write}, false)`,
      attemptId: polygraph.id,
      status: polygraph.status,
      scheduledAt: polygraph.scheduledAt,
    })
    .from(application)
    .leftJoin(polygraph, eq(polygraph.applicationId, application.id))
    .where(and(eq(application.id, applicationId), scopes.read))
    .orderBy(desc(polygraph.attemptNo))
    .limit(1);
  return row ?? null;
}

export function insertPendingResultFile(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly attemptId: string;
    readonly size: number;
    readonly uploadedBy: string;
  },
) {
  return db.insert(fileObject).values({
    id: row.id,
    bucket: 'polygraph',
    storageKey: fileStorageKey(row.verticalId, row.id),
    verticalId: row.verticalId,
    ownerType: 'polygraph',
    ownerId: row.attemptId,
    originalFilename: POLYGRAPH_FILE_NAME,
    mimeType: POLYGRAPH_FILE_MIME,
    sizeBytes: BigInt(row.size),
    uploadedBy: row.uploadedBy,
  });
}

const resultFile = and(
  eq(fileObject.bucket, 'polygraph'),
  eq(fileObject.ownerType, 'polygraph'),
)!;

export async function findOwnResultUpload(
  db: DbExecutor,
  fileId: string,
  userId: string,
) {
  const [row] = await db
    .select({
      id: fileObject.id,
      status: fileObject.status,
      storageKey: fileObject.storageKey,
      size: fileObject.sizeBytes,
      attemptId: polygraph.id,
      attemptNo: polygraph.attemptNo,
      applicationId: polygraph.applicationId,
    })
    .from(fileObject)
    .innerJoin(polygraph, eq(polygraph.id, fileObject.ownerId))
    .where(
      and(
        eq(fileObject.id, fileId),
        resultFile,
        eq(fileObject.uploadedBy, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type OwnResultUpload = NonNullable<
  Awaited<ReturnType<typeof findOwnResultUpload>>
>;

export async function lockUnusedResultFile(
  db: DbExecutor,
  file: {
    readonly fileId: string;
    readonly attemptId: string;
    readonly userId: string;
  },
): Promise<boolean> {
  const rows = await db
    .select({ id: fileObject.id })
    .from(fileObject)
    .where(
      and(
        eq(fileObject.id, file.fileId),
        resultFile,
        eq(fileObject.ownerId, file.attemptId),
        eq(fileObject.uploadedBy, file.userId),
        eq(fileObject.status, 'READY'),
        notExists(
          db
            .select({ one: sql`1` })
            .from(polygraphResult)
            .where(eq(polygraphResult.fileId, fileObject.id)),
        ),
      ),
    )
    .for('update');
  return rows.length === 1;
}

export async function appendResultRevision(
  db: DbExecutor,
  row: Pick<
    typeof polygraphResult.$inferInsert,
    | 'polygraphId'
    | 'outcome'
    | 'comment'
    | 'fileId'
    | 'recordedBy'
    | 'recordedAt'
  >,
): Promise<number> {
  const [inserted] = await db
    .insert(polygraphResult)
    .values({
      ...row,
      revisionNo: sql`(select coalesce(max(${polygraphResult.revisionNo}), 0) + 1 from ${polygraphResult} where ${polygraphResult.polygraphId} = ${row.polygraphId})`,
    })
    .returning({ revisionNo: polygraphResult.revisionNo });
  return inserted!.revisionNo;
}

export async function findReadableResultFile(
  db: DbExecutor,
  ids: { readonly applicationId: string; readonly resultId: string },
  scopes: { readonly read: SQL; readonly fileRead: SQL },
) {
  const [row] = await db
    .select({
      attemptId: polygraph.id,
      attemptNo: polygraph.attemptNo,
      revisionNo: polygraphResult.revisionNo,
      candidateId: application.candidateId,
      storageKey: fileObject.storageKey,
      size: fileObject.sizeBytes,
      etag: fileObject.etag,
    })
    .from(polygraphResult)
    .innerJoin(polygraph, eq(polygraph.id, polygraphResult.polygraphId))
    .innerJoin(application, eq(application.id, polygraph.applicationId))
    .innerJoin(fileObject, eq(fileObject.id, polygraphResult.fileId))
    .where(
      and(
        eq(polygraphResult.id, ids.resultId),
        eq(application.id, ids.applicationId),
        resultFile,
        eq(fileObject.ownerId, polygraph.id),
        eq(fileObject.status, 'READY'),
        scopes.read,
        scopes.fileRead,
      ),
    )
    .limit(1);
  return row ?? null;
}
