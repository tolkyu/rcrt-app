import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { probation } from '../db/schema';

export type NewProbation = Omit<
  typeof probation.$inferInsert,
  'plannedEndDate'
>;

export async function insertProbations(
  db: DbExecutor,
  rows: readonly NewProbation[],
): Promise<void> {
  if (!rows.length) return;
  await db.insert(probation).values(
    rows.map((row) => ({
      ...row,
      plannedEndDate: sql`${row.startDate}::date + ${row.probationDays - 1}::int`,
    })),
  );
}
