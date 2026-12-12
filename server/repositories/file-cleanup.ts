import { and, asc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { fileObject } from '../db/schema';

export async function purgeExpiredPending(
  db: DbExecutor,
  createdBefore: Date,
  now: Date,
  limit: number,
): Promise<number> {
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
      inArray(
        fileObject.id,
        db
          .select({ id: fileObject.id })
          .from(fileObject)
          .where(
            and(
              eq(fileObject.status, 'PENDING'),
              lt(fileObject.createdAt, createdBefore),
            ),
          )
          .orderBy(asc(fileObject.createdAt), asc(fileObject.id))
          .limit(limit)
          .for('update', { skipLocked: true }),
      ),
    )
    .returning({ id: fileObject.id });
  return rows.length;
}

export function listObjectsToRemove(
  db: DbExecutor,
  afterId: string | null,
  limit: number,
) {
  return db
    .select({
      id: fileObject.id,
      bucket: fileObject.bucket,
      storageKey: fileObject.storageKey,
    })
    .from(fileObject)
    .where(
      and(
        inArray(fileObject.status, ['PURGED', 'REJECTED']),
        isNull(fileObject.storageDeletedAt),
        afterId ? gt(fileObject.id, afterId) : sql`true`,
      ),
    )
    .orderBy(asc(fileObject.id))
    .limit(limit);
}

export async function markStorageDeleted(
  db: DbExecutor,
  fileId: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(fileObject)
    .set({ storageDeletedAt: now })
    .where(
      and(
        eq(fileObject.id, fileId),
        inArray(fileObject.status, ['PURGED', 'REJECTED']),
        isNull(fileObject.storageDeletedAt),
      ),
    )
    .returning({ id: fileObject.id });
  return rows.length === 1;
}
