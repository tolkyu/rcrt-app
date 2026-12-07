import { and, eq, gte, lt } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { idempotencyKey } from '../db/schema';

export type IdempotencyClaim =
  | { readonly replayed: false }
  | {
      readonly replayed: true;
      readonly requestHash: string;
      readonly resourceId: string;
    };

export async function claimIdempotencyKey(
  db: DbExecutor,
  claim: {
    readonly userId: string;
    readonly operation: string;
    readonly key: string;
    readonly requestHash: string;
    readonly resourceId: string;
    readonly now: Date;
    readonly expiredBefore: Date;
  },
): Promise<IdempotencyClaim> {
  const [claimed] = await db
    .insert(idempotencyKey)
    .values({
      userId: claim.userId,
      operation: claim.operation,
      key: claim.key,
      requestHash: claim.requestHash,
      resourceId: claim.resourceId,
      createdAt: claim.now,
    })
    .onConflictDoUpdate({
      target: [
        idempotencyKey.userId,
        idempotencyKey.operation,
        idempotencyKey.key,
      ],
      set: {
        requestHash: claim.requestHash,
        resourceId: claim.resourceId,
        createdAt: claim.now,
      },
      setWhere: lt(idempotencyKey.createdAt, claim.expiredBefore),
    })
    .returning({ id: idempotencyKey.id });
  if (claimed) return { replayed: false };
  const [existing] = await db
    .select({
      requestHash: idempotencyKey.requestHash,
      resourceId: idempotencyKey.resourceId,
    })
    .from(idempotencyKey)
    .where(
      and(
        eq(idempotencyKey.userId, claim.userId),
        eq(idempotencyKey.operation, claim.operation),
        eq(idempotencyKey.key, claim.key),
      ),
    )
    .limit(1);
  if (!existing) throw new Error('Idempotency key vanished during the claim');
  return { replayed: true, ...existing };
}

export async function findIdempotencyKey(
  db: DbExecutor,
  lookup: {
    readonly userId: string;
    readonly operation: string;
    readonly key: string;
    readonly liveAfter: Date;
  },
) {
  const [row] = await db
    .select({
      requestHash: idempotencyKey.requestHash,
      resourceId: idempotencyKey.resourceId,
    })
    .from(idempotencyKey)
    .where(
      and(
        eq(idempotencyKey.userId, lookup.userId),
        eq(idempotencyKey.operation, lookup.operation),
        eq(idempotencyKey.key, lookup.key),
        gte(idempotencyKey.createdAt, lookup.liveAfter),
      ),
    )
    .limit(1);
  return row ?? null;
}
