import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { cvStorageKey } from '../../lib/file-content';
import type { DbExecutor } from '../db';
import { candidate, candidateFile, fileObject } from '../db/schema';

export interface UploadTarget {
  readonly id: string;
  readonly verticalId: string;
  readonly version: number;
  readonly canUpload: boolean;
}

export async function findUploadTarget(
  db: DbExecutor,
  scopes: { readonly read: SQL; readonly upload: SQL },
  candidateId: string,
  lock = false,
): Promise<UploadTarget | null> {
  const query = db
    .select({
      id: candidate.id,
      verticalId: candidate.verticalId,
      version: candidate.version,
      canUpload: sql<boolean>`${scopes.upload}`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read))
    .limit(1);
  const [row] = await (lock ? query.for('no key update') : query);
  return row ?? null;
}

export function insertPendingCv(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly candidateId: string;
    readonly filename: string;
    readonly mimeType: string;
    readonly size: number;
    readonly uploadedBy: string;
  },
) {
  return db.insert(fileObject).values({
    id: row.id,
    bucket: 'cv',
    storageKey: cvStorageKey(row.verticalId, row.id),
    verticalId: row.verticalId,
    ownerType: 'candidate',
    ownerId: row.candidateId,
    originalFilename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: BigInt(row.size),
    uploadedBy: row.uploadedBy,
  });
}

const ownUpload = (fileId: string, userId: string) =>
  and(
    eq(fileObject.id, fileId),
    inArray(fileObject.bucket, ['cv', 'photo']),
    eq(fileObject.ownerType, 'candidate'),
    eq(fileObject.uploadedBy, userId),
  );

export async function findOwnUpload(
  db: DbExecutor,
  fileId: string,
  userId: string,
  lock = false,
) {
  const query = db
    .select({
      id: fileObject.id,
      bucket: fileObject.bucket,
      status: fileObject.status,
      expectedVersion: fileObject.expectedVersion,
      candidateId: fileObject.ownerId,
      storageKey: fileObject.storageKey,
      filename: fileObject.originalFilename,
      mimeType: fileObject.mimeType,
      size: fileObject.sizeBytes,
    })
    .from(fileObject)
    .where(ownUpload(fileId, userId))
    .limit(1);
  const [row] = await (lock ? query.for('update') : query);
  return row ?? null;
}

export async function markFileReady(
  db: DbExecutor,
  fileId: string,
  stored: { readonly size: number; readonly etag: string },
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(fileObject)
    .set({
      status: 'READY',
      sizeBytes: BigInt(stored.size),
      etag: stored.etag,
      completedAt: now,
    })
    .where(and(eq(fileObject.id, fileId), eq(fileObject.status, 'PENDING')))
    .returning({ id: fileObject.id });
  return rows.length === 1;
}

export async function markFileRejected(
  db: DbExecutor,
  fileId: string,
): Promise<boolean> {
  const rows = await db
    .update(fileObject)
    .set({ status: 'REJECTED' })
    .where(and(eq(fileObject.id, fileId), eq(fileObject.status, 'PENDING')))
    .returning({ id: fileObject.id });
  return rows.length === 1;
}

export async function appendCvVersion(
  db: DbExecutor,
  row: {
    readonly candidateId: string;
    readonly fileObjectId: string;
    readonly createdBy: string;
    readonly createdAt: Date;
  },
): Promise<number> {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`candidate_file:${row.candidateId}`}, 0))`,
  );
  const [latest] = await db
    .select({
      version: sql<number>`coalesce(max(${candidateFile.version}), 0)::int`,
    })
    .from(candidateFile)
    .where(
      and(
        eq(candidateFile.candidateId, row.candidateId),
        eq(candidateFile.kind, 'CV'),
      ),
    );
  const version = (latest?.version ?? 0) + 1;
  await db.insert(candidateFile).values({ ...row, kind: 'CV', version });
  return version;
}

export async function findReadableCv(
  db: DbExecutor,
  scopes: { readonly read: SQL; readonly fileRead: SQL },
  fileId: string,
) {
  const [row] = await db
    .select({
      id: fileObject.id,
      candidateId: candidate.id,
      verticalId: candidate.verticalId,
      storageKey: fileObject.storageKey,
      filename: fileObject.originalFilename,
      mimeType: fileObject.mimeType,
      size: fileObject.sizeBytes,
      etag: fileObject.etag,
      version: candidateFile.version,
    })
    .from(fileObject)
    .innerJoin(candidateFile, eq(candidateFile.fileObjectId, fileObject.id))
    .innerJoin(candidate, eq(candidate.id, candidateFile.candidateId))
    .where(
      and(
        eq(fileObject.id, fileId),
        eq(fileObject.bucket, 'cv'),
        eq(fileObject.status, 'READY'),
        isNull(candidateFile.deletedAt),
        eq(candidateFile.kind, 'CV'),
        scopes.read,
        scopes.fileRead,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findCandidateFilesTarget(
  db: DbExecutor,
  scopes: {
    readonly read: SQL;
    readonly fileRead: SQL;
    readonly upload: SQL;
  },
  candidateId: string,
) {
  const [row] = await db
    .select({
      id: candidate.id,
      canUpload: sql<boolean>`coalesce(${scopes.upload}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read, scopes.fileRead))
    .limit(1);
  return row ?? null;
}

export function listReadyCvVersions(db: DbExecutor, candidateId: string) {
  return db
    .select({
      fileId: fileObject.id,
      version: candidateFile.version,
      mime: fileObject.mimeType,
      size: fileObject.sizeBytes,
      filename: fileObject.originalFilename,
      createdAt: candidateFile.createdAt,
    })
    .from(candidateFile)
    .innerJoin(fileObject, eq(fileObject.id, candidateFile.fileObjectId))
    .where(
      and(
        eq(candidateFile.candidateId, candidateId),
        eq(candidateFile.kind, 'CV'),
        isNull(candidateFile.deletedAt),
        eq(fileObject.bucket, 'cv'),
        eq(fileObject.status, 'READY'),
      ),
    )
    .orderBy(desc(candidateFile.version))
    .limit(200);
}
