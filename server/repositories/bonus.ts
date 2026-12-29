import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { POSITION_LIST_LIMIT } from '../../lib/schemas/position';
import type { DbExecutor } from '../db';
import { bonusChange, position, vacancy } from '../db/schema';
import type { LatestVacancyChange } from '../domain/bonus/changes';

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

const vacancyTermColumns = {
  id: vacancy.id,
  verticalId: vacancy.verticalId,
  positionId: vacancy.positionId,
  status: vacancy.status,
  deletedAt: vacancy.deletedAt,
  override: vacancy.bonusOverride,
  amountMinor: vacancy.bonusAmountMinor,
};

export async function findVacancyBonusRow(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select(vacancyTermColumns)
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), scope))
    .limit(1);
  return row ?? null;
}

export async function lockVacancyBonusRow(
  db: DbExecutor,
  scope: SQL,
  vacancyId: string,
) {
  const [row] = await db
    .select(vacancyTermColumns)
    .from(vacancy)
    .where(and(eq(vacancy.id, vacancyId), scope))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

export async function findPositionTerms(
  db: DbExecutor,
  positionId: string | null,
) {
  if (positionId === null) return { amountMinor: null, scheme: null };
  const [row] = await db
    .select(termColumns)
    .from(position)
    .where(eq(position.id, positionId))
    .limit(1);
  return {
    amountMinor: row?.amountMinor ?? null,
    scheme: row?.scheme ?? null,
  };
}

export async function setVacancyBonus(
  db: DbExecutor,
  vacancyId: string,
  terms: Pick<
    typeof vacancy.$inferSelect,
    'bonusOverride' | 'bonusAmountMinor'
  >,
): Promise<void> {
  await db.update(vacancy).set(terms).where(eq(vacancy.id, vacancyId));
}

export async function findLatestVacancyChange(
  db: DbExecutor,
  vacancyId: string,
): Promise<LatestVacancyChange | null> {
  const rows = await db
    .select({
      id: bonusChange.id,
      correctsId: bonusChange.correctsId,
      requestedBy: bonusChange.requestedBy,
      decidedBy: bonusChange.decidedBy,
      decidedAt: bonusChange.decidedAt,
    })
    .from(bonusChange)
    .where(
      and(
        eq(bonusChange.vacancyId, vacancyId),
        eq(bonusChange.status, 'APPROVED'),
      ),
    )
    .orderBy(desc(bonusChange.decidedAt));
  const corrected = new Set(rows.map((row) => row.correctsId));
  const latest = rows.find((row) => !corrected.has(row.id));
  if (!latest) return null;
  const byId = new Map(rows.map((row) => [row.id, row]));
  let root = latest;
  while (root.correctsId) root = byId.get(root.correctsId)!;
  return {
    id: latest.id,
    direct: latest.requestedBy === latest.decidedBy,
    anchorAt: root.decidedAt!,
  };
}
