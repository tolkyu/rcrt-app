import { and, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { offer, probation } from '../db/schema';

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

export async function lockProbation(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      startDate: probation.startDate,
      days: probation.probationDays,
      plannedEndDate: probation.plannedEndDate,
      status: probation.status,
      actualEndDate: probation.actualEndDate,
      closedAt: probation.closedAt,
    })
    .from(probation)
    .where(eq(probation.applicationId, applicationId))
    .for('update');
  return row ?? null;
}

export async function lockAcceptedOffer(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      id: offer.id,
      versionNo: offer.versionNo,
      days: offer.probationDays,
      answeredOn: offer.answeredOn,
      confirmedStartDate: offer.confirmedStartDate,
    })
    .from(offer)
    .where(
      and(eq(offer.applicationId, applicationId), eq(offer.status, 'ACCEPTED')),
    )
    .for('update');
  return row ?? null;
}
