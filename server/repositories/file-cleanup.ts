import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../db';
import { fileObject, offer, polygraphResult } from '../db/schema';

const purged = (now: Date) => ({
  status: 'PURGED' as const,
  originalFilename: null,
  sha256: null,
  etag: null,
  purgedAt: now,
});

export async function purgeExpiredPending(
  db: DbExecutor,
  createdBefore: Date,
  now: Date,
  limit: number,
): Promise<number> {
  const rows = await db
    .update(fileObject)
    .set(purged(now))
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

function purgeUnreferenced(
  db: DbExecutor,
  bucket: 'polygraph' | 'offer',
  reference: PgColumn,
  createdBefore: Date,
  now: Date,
  limit: number,
): Promise<number> {
  return db.transaction(async (tx) => {
    const unused = and(
      eq(fileObject.bucket, bucket),
      eq(fileObject.status, 'READY'),
      lt(fileObject.createdAt, createdBefore),
      notExists(
        tx
          .select({ one: sql`1` })
          .from(reference.table)
          .where(eq(reference, fileObject.id)),
      ),
    );
    const locked = await tx
      .select({ id: fileObject.id })
      .from(fileObject)
      .where(unused)
      .orderBy(asc(fileObject.createdAt), asc(fileObject.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    if (locked.length === 0) return 0;
    const rows = await tx
      .update(fileObject)
      .set(purged(now))
      .where(
        and(
          inArray(
            fileObject.id,
            locked.map(({ id }) => id),
          ),
          unused,
        ),
      )
      .returning({ id: fileObject.id });
    return rows.length;
  });
}

export const purgeUnusedResultFiles = (
  db: DbExecutor,
  createdBefore: Date,
  now: Date,
  limit: number,
) =>
  purgeUnreferenced(
    db,
    'polygraph',
    polygraphResult.fileId,
    createdBefore,
    now,
    limit,
  );

export const purgeUnusedOfferFiles = (
  db: DbExecutor,
  createdBefore: Date,
  now: Date,
  limit: number,
) =>
  purgeUnreferenced(db, 'offer', offer.letterFileId, createdBefore, now, limit);

export function listObjectsToRemove(
  db: DbExecutor,
  createdBefore: Date,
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
        or(
          ne(fileObject.status, 'REJECTED'),
          lt(fileObject.createdAt, createdBefore),
        ),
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
