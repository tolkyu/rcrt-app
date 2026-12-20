import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { fileStorageKey } from '../../lib/file-content';
import type { DbExecutor } from '../db';
import { candidate, fileObject } from '../db/schema';

export async function findFileBucket(
  db: DbExecutor,
  fileId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ bucket: fileObject.bucket })
    .from(fileObject)
    .where(eq(fileObject.id, fileId))
    .limit(1);
  return row?.bucket ?? null;
}

export function insertPendingPhoto(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly candidateId: string;
    readonly mimeType: string;
    readonly size: number;
    readonly uploadedBy: string;
    readonly expectedVersion: number;
  },
) {
  return db.insert(fileObject).values({
    id: row.id,
    bucket: 'photo',
    storageKey: fileStorageKey(row.verticalId, row.id),
    verticalId: row.verticalId,
    ownerType: 'candidate',
    ownerId: row.candidateId,
    mimeType: row.mimeType,
    sizeBytes: BigInt(row.size),
    uploadedBy: row.uploadedBy,
    expectedVersion: row.expectedVersion,
  });
}

export function insertReadyPhoto(
  db: DbExecutor,
  row: {
    readonly id: string;
    readonly verticalId: string;
    readonly candidateId: string;
    readonly mimeType: string;
    readonly size: number;
    readonly uploadedBy: string;
    readonly now: Date;
  },
) {
  return db.insert(fileObject).values({
    id: row.id,
    bucket: 'photo',
    storageKey: fileStorageKey(row.verticalId, row.id),
    verticalId: row.verticalId,
    ownerType: 'candidate',
    ownerId: row.candidateId,
    status: 'READY',
    mimeType: row.mimeType,
    sizeBytes: BigInt(row.size),
    uploadedBy: row.uploadedBy,
    completedAt: row.now,
  });
}

export async function retireFile(
  db: DbExecutor,
  fileId: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(fileObject)
    .set({
      status: 'PURGED',
      originalFilename: null,
      sha256: null,
      etag: null,
      purgedAt: now,
    })
    .where(
      and(
        eq(fileObject.id, fileId),
        sql`${fileObject.status} IN ('PENDING','READY')`,
      ),
    )
    .returning({ id: fileObject.id });
  return rows.length === 1;
}

export async function lockCandidateForPhoto(
  db: DbExecutor,
  candidateId: string,
  scopes: { readonly read: SQL; readonly edit: SQL },
) {
  const [row] = await db
    .select({
      id: candidate.id,
      verticalId: candidate.verticalId,
      version: candidate.version,
      photoFileId: candidate.photoFileId,
      canEdit: sql<boolean>`coalesce(${scopes.edit}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read))
    .for('update');
  return row ?? null;
}

export type PhotoCandidateRow = NonNullable<
  Awaited<ReturnType<typeof lockCandidateForPhoto>>
>;

export async function setCandidatePhoto(
  db: DbExecutor,
  candidateId: string,
  expectedVersion: number,
  photoFileId: string | null,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(candidate)
    .set({
      photoFileId,
      version: sql`${candidate.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(candidate.id, candidateId),
        eq(candidate.version, expectedVersion),
        isNull(candidate.deletedAt),
      ),
    )
    .returning({ id: candidate.id });
  return rows.length === 1;
}

export async function candidatePhotoIs(
  db: DbExecutor,
  candidateId: string,
  fileId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(
      and(eq(candidate.id, candidateId), eq(candidate.photoFileId, fileId)),
    )
    .limit(1);
  return rows.length === 1;
}

export async function findReadablePhoto(
  db: DbExecutor,
  read: SQL,
  fileId: string,
) {
  const [row] = await db
    .select({
      id: fileObject.id,
      candidateId: candidate.id,
      storageKey: fileObject.storageKey,
    })
    .from(fileObject)
    .innerJoin(candidate, eq(candidate.photoFileId, fileObject.id))
    .where(
      and(
        eq(fileObject.id, fileId),
        eq(fileObject.bucket, 'photo'),
        eq(fileObject.status, 'READY'),
        read,
      ),
    )
    .limit(1);
  return row ?? null;
}
