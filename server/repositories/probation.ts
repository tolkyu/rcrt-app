import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, offer, probation } from '../db/schema';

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
      id: probation.id,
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

export async function closeActiveProbation(
  db: DbExecutor,
  close: {
    readonly id: string;
    readonly status: 'PASSED' | 'FAILED';
    readonly actualEndDate: string;
    readonly passedByOverride: boolean;
    readonly failReasonCode: string | null;
    readonly closedAt: Date;
    readonly closedBy: string;
  },
): Promise<boolean> {
  const { id, ...columns } = close;
  const rows = await db
    .update(probation)
    .set({ ...columns, updatedAt: close.closedAt })
    .where(and(eq(probation.id, id), eq(probation.status, 'ACTIVE')))
    .returning({ id: probation.id });
  return rows.length === 1;
}

export async function isApplicationInWriteScope(
  db: DbExecutor,
  applicationId: string,
  writeScope: SQL,
): Promise<boolean> {
  const rows = await db
    .select({ id: application.id })
    .from(application)
    .where(and(eq(application.id, applicationId), writeScope));
  return rows.length === 1;
}
