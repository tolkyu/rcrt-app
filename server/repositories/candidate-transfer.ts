import { and, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { candidate, candidateVerticalTransfer, vertical } from '../db/schema';

export interface CandidateTransferScopes {
  readonly read: SQL;
  readonly transfer: SQL;
}

export async function lockCandidateForTransfer(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateTransferScopes,
) {
  const [row] = await db
    .select({
      verticalId: candidate.verticalId,
      ownerId: candidate.ownerId,
      version: candidate.version,
      canTransfer: sql<boolean>`coalesce(${scopes.transfer}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read))
    .for('no key update');
  return row ?? null;
}

export async function verticalExists(db: DbExecutor, verticalId: string) {
  const [row] = await db
    .select({ id: vertical.id })
    .from(vertical)
    .where(eq(vertical.id, verticalId))
    .limit(1);
  return row !== undefined;
}

export async function findCandidateTransferState(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateTransferScopes,
) {
  const [row] = await db
    .select({
      verticalId: candidate.verticalId,
      canTransfer: sql<boolean>`coalesce(${scopes.transfer}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read));
  return row ?? null;
}

export async function findOtherVerticals(db: DbExecutor, verticalId: string) {
  return db
    .select({ id: vertical.id, name: vertical.name })
    .from(vertical)
    .where(ne(vertical.id, verticalId))
    .orderBy(sql`${vertical.name} collate "uk-UA-x-icu"`, vertical.id);
}

export async function moveCandidateToVertical(
  db: DbExecutor,
  change: {
    readonly candidateId: string;
    readonly expectedVersion: number;
    readonly scope: SQL;
    readonly toVerticalId: string;
    readonly newOwnerId: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(candidate)
    .set({
      verticalId: change.toVerticalId,
      ownerId: change.newOwnerId,
      version: sql`${candidate.version} + 1`,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(candidate.id, change.candidateId),
        eq(candidate.version, change.expectedVersion),
        isNull(candidate.deletedAt),
        isNull(candidate.mergedIntoId),
        isNull(candidate.purgedAt),
        change.scope,
      ),
    )
    .returning({ id: candidate.id });
  return rows.length === 1;
}

export async function insertCandidateTransfer(
  db: DbExecutor,
  row: typeof candidateVerticalTransfer.$inferInsert,
) {
  await db.insert(candidateVerticalTransfer).values(row);
}

export async function findCandidateTransferReplay(
  db: DbExecutor,
  input: {
    readonly candidateId: string;
    readonly actorId: string;
    readonly toVerticalId: string;
  },
) {
  const [row] = await db
    .select({ toVerticalId: candidateVerticalTransfer.toVerticalId })
    .from(candidateVerticalTransfer)
    .where(
      and(
        eq(candidateVerticalTransfer.candidateId, input.candidateId),
        eq(candidateVerticalTransfer.transferredBy, input.actorId),
        eq(candidateVerticalTransfer.toVerticalId, input.toVerticalId),
      ),
    )
    .orderBy(desc(candidateVerticalTransfer.transferredAt))
    .limit(1);
  return row ?? null;
}
