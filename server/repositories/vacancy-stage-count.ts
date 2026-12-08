import { sql } from 'drizzle-orm';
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
}
