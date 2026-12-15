import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { application, candidate } from '../db/schema';

export interface CandidateDeleteScopes {
  readonly read: SQL;
  readonly delete: SQL;
}

const columns = (scopes: CandidateDeleteScopes) => ({
  verticalId: candidate.verticalId,
  version: candidate.version,
  canDelete: sql<boolean>`coalesce(${scopes.delete}, false)`,
});

export async function lockCandidateForDelete(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateDeleteScopes,
) {
  const [row] = await db
    .select(columns(scopes))
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read))
    .for('no key update');
  return row ?? null;
}

export async function hasActiveApplication(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await db
    .select({ id: application.id })
    .from(application)
    .where(
      and(
        eq(application.candidateId, candidateId),
        isNull(application.deletedAt),
        inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function markCandidateDeleted(
  db: DbExecutor,
  change: {
    readonly candidateId: string;
    readonly expectedVersion: number;
    readonly scope: SQL;
    readonly actorId: string;
    readonly reason: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(candidate)
    .set({
      deletedAt: change.now,
      deletedBy: change.actorId,
      deleteReason: change.reason,
      version: sql`${candidate.version} + 1`,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(candidate.id, change.candidateId),
        eq(candidate.version, change.expectedVersion),
        isNull(candidate.deletedAt),
        change.scope,
      ),
    )
    .returning({ id: candidate.id });
  return rows.length === 1;
}

export async function findCandidateDeleteReplay(
  db: DbExecutor,
  input: {
    readonly candidateId: string;
    readonly actorId: string;
    readonly scopes: CandidateDeleteScopes;
  },
) {
  const [row] = await db
    .select(columns(input.scopes))
    .from(candidate)
    .where(
      and(
        eq(candidate.id, input.candidateId),
        isNotNull(candidate.deletedAt),
        eq(candidate.deletedBy, input.actorId),
        isNull(candidate.mergedIntoId),
        isNull(candidate.purgedAt),
        input.scopes.read,
      ),
    )
    .limit(1);
  return row ?? null;
}
