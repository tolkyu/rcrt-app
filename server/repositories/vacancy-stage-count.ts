import { and, eq, gt, sql } from 'drizzle-orm';
import type { Stage } from '../authz/types';
import type { DbExecutor } from '../db';
import { vacancyStageCount } from '../db/schema';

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
