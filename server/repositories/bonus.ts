import { and, eq, sql, type SQL } from 'drizzle-orm';
import { POSITION_LIST_LIMIT } from '../../lib/schemas/position';
import type { DbExecutor } from '../db';
import { bonusChange, position } from '../db/schema';

const termColumns = {
  id: position.id,
  verticalId: position.verticalId,
  amountMinor: position.bonusAmountMinor,
  scheme: position.bonusScheme,
};

export async function listBonusPositions(
  db: DbExecutor,
  scope: SQL,
  verticalId: string | undefined,
) {
  return db
    .select({
      ...termColumns,
      name: position.name,
      isActive: position.isActive,
    })
    .from(position)
    .where(
      and(scope, verticalId ? eq(position.verticalId, verticalId) : undefined),
    )
    .orderBy(
      position.verticalId,
      sql`${position.name} collate "uk-UA-x-icu"`,
      position.id,
    )
    .limit(POSITION_LIST_LIMIT + 1);
}

export async function lockBonusPosition(
  db: DbExecutor,
  scope: SQL,
  positionId: string,
) {
  const [row] = await db
    .select(termColumns)
    .from(position)
    .where(and(eq(position.id, positionId), scope))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

export async function setPositionBonus(
  db: DbExecutor,
  positionId: string,
  terms: Pick<typeof position.$inferSelect, 'bonusAmountMinor' | 'bonusScheme'>,
  now: Date,
): Promise<void> {
  await db
    .update(position)
    .set({ ...terms, updatedAt: now })
    .where(eq(position.id, positionId));
}

export async function insertBonusChange(
  db: DbExecutor,
  row: typeof bonusChange.$inferInsert,
) {
  const [inserted] = await db.insert(bonusChange).values(row).returning();
  return inserted!;
}

export async function findBonusChange(db: DbExecutor, changeId: string) {
  const [row] = await db
    .select()
    .from(bonusChange)
    .where(eq(bonusChange.id, changeId))
    .limit(1);
  return row ?? null;
}

export type BonusChangeRow = Awaited<ReturnType<typeof insertBonusChange>>;
