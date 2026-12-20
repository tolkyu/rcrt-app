import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { ATTACHMENT_LIMIT } from '../../lib/schemas/candidate-file';
import { fileStorageKey } from '../../lib/file-content';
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

export type CandidateFileBucket = 'cv' | 'attachment';
export type CandidateFileKind = 'CV' | 'ATTACHMENT';

export function insertPendingFile(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly bucket: CandidateFileBucket;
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
    bucket: row.bucket,
    storageKey: fileStorageKey(row.verticalId, row.id),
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
    inArray(fileObject.bucket, ['cv', 'attachment', 'photo']),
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

export async function lockCandidateFiles(
  db: DbExecutor,
  candidateId: string,
): Promise<void> {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`candidate_file:${candidateId}`}, 0))`,
  );
}

export async function appendFileVersion(
  db: DbExecutor,
  row: {
    readonly kind: CandidateFileKind;
    readonly candidateId: string;
    readonly fileObjectId: string;
    readonly createdBy: string;
    readonly createdAt: Date;
  },
): Promise<number> {
  await lockCandidateFiles(db, row.candidateId);
  const [latest] = await db
    .select({
      version: sql<number>`coalesce(max(${candidateFile.version}), 0)::int`,
    })
    .from(candidateFile)
    .where(
      and(
        eq(candidateFile.candidateId, row.candidateId),
        eq(candidateFile.kind, row.kind),
      ),
    );
  const version = (latest?.version ?? 0) + 1;
  await db.insert(candidateFile).values({ ...row, version });
  return version;
}

export async function findReadableFile(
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
      bucket: sql<CandidateFileBucket>`${fileObject.bucket}`,
      kind: candidateFile.kind,
    })
    .from(fileObject)
    .innerJoin(candidateFile, eq(candidateFile.fileObjectId, fileObject.id))
    .innerJoin(candidate, eq(candidate.id, candidateFile.candidateId))
    .where(
      and(
        eq(fileObject.id, fileId),
        inArray(fileObject.bucket, ['cv', 'attachment']),
        eq(fileObject.status, 'READY'),
        isNull(candidateFile.deletedAt),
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
    readonly removeAny: SQL;
  },
  candidateId: string,
) {
  const [row] = await db
    .select({
      id: candidate.id,
      canUpload: sql<boolean>`coalesce(${scopes.upload}, false)`,
      canRemoveAny: sql<boolean>`coalesce(${scopes.removeAny}, false)`,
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

export function listReadyAttachments(db: DbExecutor, candidateId: string) {
  return db
    .select({
      fileId: fileObject.id,
      mime: fileObject.mimeType,
      size: fileObject.sizeBytes,
      filename: fileObject.originalFilename,
      createdAt: candidateFile.createdAt,
      createdBy: candidateFile.createdBy,
    })
    .from(candidateFile)
    .innerJoin(fileObject, eq(fileObject.id, candidateFile.fileObjectId))
    .where(
      and(
        eq(candidateFile.candidateId, candidateId),
        eq(candidateFile.kind, 'ATTACHMENT'),
        isNull(candidateFile.deletedAt),
        eq(fileObject.bucket, 'attachment'),
        eq(fileObject.status, 'READY'),
      ),
    )
    .orderBy(desc(candidateFile.createdAt), desc(candidateFile.version))
    .limit(ATTACHMENT_LIMIT);
}

export async function countLiveAttachments(
  db: DbExecutor,
  candidateId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(candidateFile)
    .where(
      and(
        eq(candidateFile.candidateId, candidateId),
        eq(candidateFile.kind, 'ATTACHMENT'),
        isNull(candidateFile.deletedAt),
      ),
    );
  return row?.count ?? 0;
}

export async function findFileForRemoval(
  db: DbExecutor,
  scopes: {
    readonly read: SQL;
    readonly fileRead: SQL;
    readonly removeAny: SQL;
  },
  target: { readonly candidateId: string; readonly fileId: string },
) {
  const [row] = await db
    .select({
      id: candidateFile.id,
      kind: candidateFile.kind,
      version: candidateFile.version,
      createdBy: candidateFile.createdBy,
      deletedAt: candidateFile.deletedAt,
      filename: fileObject.originalFilename,
      verticalId: candidate.verticalId,
      canRemoveAny: sql<boolean>`coalesce(${scopes.removeAny}, false)`,
    })
    .from(candidateFile)
    .innerJoin(fileObject, eq(fileObject.id, candidateFile.fileObjectId))
    .innerJoin(candidate, eq(candidate.id, candidateFile.candidateId))
    .where(
      and(
        eq(candidate.id, target.candidateId),
        eq(candidateFile.fileObjectId, target.fileId),
        eq(fileObject.status, 'READY'),
        scopes.read,
        scopes.fileRead,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function softRemoveAttachment(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly removedBy: string;
    readonly removedAt: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(candidateFile)
    .set({
      deletedAt: change.removedAt,
      deletedBy: change.removedBy,
      deleteReason: 'REMOVED_BY_USER',
    })
    .where(
      and(
        eq(candidateFile.id, change.id),
        eq(candidateFile.kind, 'ATTACHMENT'),
        isNull(candidateFile.deletedAt),
      ),
    )
    .returning({ id: candidateFile.id });
  return rows.length === 1;
}
