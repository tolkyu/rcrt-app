import { and, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import { application, candidate } from '../db/schema';

const activeStages = sql.join(
  ACTIVE_APPLICATION_STAGES.map((stage) => sql`${stage}`),
  sql`, `,
);

const FILE_VERSION_PARK = 10000;

export async function lockCandidateForMerge(
  db: DbExecutor,
  candidateId: string,
  scopes: { readonly read: SQL; readonly merge: SQL },
) {
  const [row] = await db
    .select({
      id: candidate.id,
      verticalId: candidate.verticalId,
      version: candidate.version,
      formerEmployee: candidate.formerEmployee,
      formerEmployeeLeftOn: candidate.formerEmployeeLeftOn,
      lastActivityAt: candidate.lastActivityAt,
      canMerge: sql<boolean>`coalesce(${scopes.merge}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read))
    .for('no key update');
  return row ?? null;
}

export type MergeCandidateRow = NonNullable<
  Awaited<ReturnType<typeof lockCandidateForMerge>>
>;

export async function isMergeTargetEarlier(
  db: DbExecutor,
  ids: { readonly winnerId: string; readonly loserId: string },
): Promise<boolean> {
  const loser = alias(candidate, 'merge_loser');
  const [row] = await db
    .select({
      isEarlier: sql<boolean>`(${candidate.createdAt}, ${candidate.id}) < (${loser.createdAt}, ${loser.id})`,
    })
    .from(candidate)
    .innerJoin(loser, eq(loser.id, ids.loserId))
    .where(eq(candidate.id, ids.winnerId));
  return row?.isEarlier ?? false;
}

export async function hasActiveApplicationInSameGroup(
  db: DbExecutor,
  winnerId: string,
  loserId: string,
): Promise<boolean> {
  const rows = await db.execute(sql`
    select 1 from app.application l
    join app.application w on w.position_id = l.position_id
    where l.candidate_id = ${loserId}::uuid and w.candidate_id = ${winnerId}::uuid
      and l.deleted_at is null and w.deleted_at is null
      and l.stage in (${activeStages}) and w.stage in (${activeStages})
    limit 1
  `);
  return rows.length > 0;
}

export async function moveApplications(
  db: DbExecutor,
  fromId: string,
  toId: string,
  now: Date,
) {
  const moving = await db
    .select({ id: application.id, verticalId: application.verticalId })
    .from(application)
    .where(eq(application.candidateId, fromId))
    .orderBy(application.id)
    .for('update');
  if (moving.length === 0) return moving;
  await db.execute(sql`
    update app.application
    set candidate_id = ${toId}::uuid, version = version + 1, updated_at = ${now.toISOString()}::timestamptz
    where id in (${sql.join(
      moving.map(({ id }) => sql`${id}::uuid`),
      sql`, `,
    )})
  `);
  return moving;
}

export async function moveAndRenumberFiles(
  db: DbExecutor,
  fromId: string,
  toId: string,
): Promise<number> {
  for (const id of [fromId, toId].sort())
    await db.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`candidate_file:${id}`}, 0))`,
    );
  const moving = await db.execute(sql`
    select count(*)::int as count from app.candidate_file where candidate_id = ${fromId}::uuid
  `);
  const count = Number(moving[0]?.count ?? 0);
  if (count === 0) return 0;
  await db.execute(sql`
    update app.candidate_file set version = version + ${FILE_VERSION_PARK}
    where candidate_id in (${fromId}::uuid, ${toId}::uuid)
  `);
  await db.execute(sql`
    update app.candidate_file f
    set candidate_id = ${toId}::uuid, version = ranked.version
    from (
      select id, row_number() over (partition by kind order by created_at, id)::int as version
      from app.candidate_file
      where candidate_id in (${fromId}::uuid, ${toId}::uuid)
    ) ranked
    where f.id = ranked.id
  `);
  return count;
}

export async function repointMergedChildren(
  db: DbExecutor,
  fromId: string,
  toId: string,
): Promise<number> {
  const rows = await db.execute(sql`
    update app.candidate set merged_into_id = ${toId}::uuid
    where merged_into_id = ${fromId}::uuid
    returning id
  `);
  return rows.length;
}

export async function markCandidateMerged(
  db: DbExecutor,
  change: {
    readonly loserId: string;
    readonly loserVersion: number;
    readonly winnerId: string;
    readonly actorId: string;
    readonly reason: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(candidate)
    .set({
      mergedIntoId: change.winnerId,
      deletedAt: change.now,
      deletedBy: change.actorId,
      deleteReason: change.reason,
      version: sql`${candidate.version} + 1`,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(candidate.id, change.loserId),
        eq(candidate.version, change.loserVersion),
      ),
    )
    .returning({ id: candidate.id });
  return rows.length === 1;
}

export async function touchMergeWinner(
  db: DbExecutor,
  change: {
    readonly winnerId: string;
    readonly winnerVersion: number;
    readonly lastActivityAt: Date;
    readonly formerEmployee?: { readonly leftOn: string | null };
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(candidate)
    .set({
      lastActivityAt: change.lastActivityAt,
      ...(change.formerEmployee
        ? {
            formerEmployee: true,
            formerEmployeeLeftOn: change.formerEmployee.leftOn,
          }
        : {}),
      version: sql`${candidate.version} + 1`,
      updatedAt: change.now,
    })
    .where(
      and(
        eq(candidate.id, change.winnerId),
        eq(candidate.version, change.winnerVersion),
      ),
    )
    .returning({ id: candidate.id });
  return rows.length === 1;
}
