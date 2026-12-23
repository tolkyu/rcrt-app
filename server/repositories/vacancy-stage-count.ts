import { and, eq, gt, gte, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { APPLICATION_STAGES } from '../../lib/candidate-options';
import type { Stage } from '../authz/types';
import type { DbExecutor } from '../db';
import { application, candidate, vacancyStageCount } from '../db/schema';

export async function incrementStageCount(
  db: DbExecutor,
  vacancyId: string,
  stage: Stage,
) {
  await db
    .insert(vacancyStageCount)
    .values({ vacancyId, stage, count: 1 })
    .onConflictDoUpdate({
      target: [vacancyStageCount.vacancyId, vacancyStageCount.stage],
      set: { count: sql`${vacancyStageCount.count} + 1` },
    });
}

export async function moveStageCount(
  db: DbExecutor,
  vacancyId: string,
  from: Stage,
  to: Stage,
) {
  if (from === to) return;
  await db
    .insert(vacancyStageCount)
    .values({ vacancyId, stage: to, count: 0 })
    .onConflictDoNothing();
  const locked = await db
    .select({ stage: vacancyStageCount.stage })
    .from(vacancyStageCount)
    .where(
      and(
        eq(vacancyStageCount.vacancyId, vacancyId),
        inArray(vacancyStageCount.stage, [from, to]),
      ),
    )
    .orderBy(
      sql`array_position(${sql.raw(
        `ARRAY[${APPLICATION_STAGES.map((stage) => `'${stage}'`).join(',')}]::text[]`,
      )}, ${vacancyStageCount.stage})`,
    )
    .for('update');
  if (!locked.some((row) => row.stage === from))
    throw new Error('STAGE_COUNT_DRIFT');
  await decrementStageCount(db, vacancyId, from);
  await incrementStageCount(db, vacancyId, to);
}

export async function applyStageDeltas(
  db: DbExecutor,
  vacancyId: string,
  deltas: readonly { readonly stage: Stage; readonly delta: number }[],
) {
  for (const { stage, delta } of deltas) {
    if (delta > 0) {
      await db
        .insert(vacancyStageCount)
        .values({ vacancyId, stage, count: delta })
        .onConflictDoUpdate({
          target: [vacancyStageCount.vacancyId, vacancyStageCount.stage],
          set: { count: sql`${vacancyStageCount.count} + ${delta}` },
        });
      continue;
    }
    const rows = await db
      .update(vacancyStageCount)
      .set({ count: sql`${vacancyStageCount.count} + ${delta}` })
      .where(
        and(
          eq(vacancyStageCount.vacancyId, vacancyId),
          eq(vacancyStageCount.stage, stage),
          gte(vacancyStageCount.count, -delta),
        ),
      )
      .returning({ count: vacancyStageCount.count });
    if (rows.length !== 1) throw new Error('STAGE_COUNT_DRIFT');
  }
}

export async function recountStageCounts(db: DbExecutor) {
  await db.execute(sql`
    insert into ${vacancyStageCount} (vacancy_id, stage, count)
    select vacancy_id, stage, count(*)::integer from app.application
    where deleted_at is null group by vacancy_id, stage
    on conflict (vacancy_id, stage) do update set count = excluded.count
  `);
  await db.execute(sql`
    update ${vacancyStageCount} set count = 0
    where count <> 0 and not exists (
      select 1 from app.application a
      where a.vacancy_id = ${vacancyStageCount.vacancyId}
        and a.stage = ${vacancyStageCount.stage}
        and a.deleted_at is null
    )
  `);
}

export async function decrementStageCount(
  db: DbExecutor,
  vacancyId: string,
  stage: Stage,
) {
  const rows = await db
    .update(vacancyStageCount)
    .set({ count: sql`${vacancyStageCount.count} - 1` })
    .where(
      and(
        eq(vacancyStageCount.vacancyId, vacancyId),
        eq(vacancyStageCount.stage, stage),
        gt(vacancyStageCount.count, 0),
      ),
    )
    .returning({ count: vacancyStageCount.count });
  if (rows.length !== 1) throw new Error('STAGE_COUNT_DRIFT');
}

export type StageCountRow = Pick<
  typeof vacancyStageCount.$inferSelect,
  'stage' | 'count'
>;

export async function readStageCounters(
  db: Pick<DbExecutor, 'select'>,
  vacancyId: string,
): Promise<StageCountRow[]> {
  return db
    .select({ stage: vacancyStageCount.stage, count: vacancyStageCount.count })
    .from(vacancyStageCount)
    .where(eq(vacancyStageCount.vacancyId, vacancyId));
}

export async function countVisibleByStage(
  db: Pick<DbExecutor, 'select'>,
  vacancyId: string,
  scope: SQL,
): Promise<StageCountRow[]> {
  return db
    .select({ stage: application.stage, count: sql<number>`count(*)::integer` })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(
        eq(application.vacancyId, vacancyId),
        isNull(application.deletedAt),
        scope,
      ),
    )
    .groupBy(application.stage);
}
