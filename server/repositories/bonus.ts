import {
  and,
  desc,
  eq,
  getTableColumns,
  gt,
  isNotNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  BONUS_CHANGE_PAGE,
  type BONUS_CHANGE_STATUSES,
} from '../../lib/bonus-options';
import type { TimeUuidCursor } from '../../lib/schemas/cursor';
import { POSITION_LIST_LIMIT } from '../../lib/schemas/position';
import type { DbExecutor } from '../db';
import {
  appUser,
  bonusChange,
  position,
  userRole,
  vacancy,
} from '../db/schema';
import type { LatestVacancyChange } from '../domain/bonus/changes';

const pendingColumns = {
  id: bonusChange.id,
  mode: bonusChange.mode,
  amountMinor: bonusChange.amountMinor,
  reason: bonusChange.reason,
  requestedAt: bonusChange.requestedAt,
  requestedBy: bonusChange.requestedBy,
};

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
      pending: pendingColumns,
      pendingByName: appUser.fullName,
    })
    .from(position)
    .leftJoin(
      bonusChange,
      and(
        eq(bonusChange.positionId, position.id),
        eq(bonusChange.status, 'PENDING'),
      ),
    )
    .leftJoin(appUser, eq(appUser.id, bonusChange.requestedBy))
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

type ChangeTarget =
  { readonly positionId: string } | { readonly vacancyId: string };

const pendingOf = (target: ChangeTarget) =>
  and(
    'positionId' in target
      ? eq(bonusChange.positionId, target.positionId)
      : eq(bonusChange.vacancyId, target.vacancyId),
    eq(bonusChange.status, 'PENDING'),
  );

export async function findPendingChange(db: DbExecutor, target: ChangeTarget) {
  const [row] = await db
    .select({ ...pendingColumns, requestedByName: appUser.fullName })
    .from(bonusChange)
    .innerJoin(appUser, eq(appUser.id, bonusChange.requestedBy))
    .where(pendingOf(target))
    .limit(1);
  return row ?? null;
}

export async function supersedePendingChange(
  db: DbExecutor,
  target: ChangeTarget,
  decidedBy: string,
  decidedAt: Date,
): Promise<string | undefined> {
  const [row] = await db
    .update(bonusChange)
    .set({ status: 'SUPERSEDED', decidedBy, decidedAt })
    .where(pendingOf(target))
    .returning({ id: bonusChange.id });
  return row?.id;
}

export async function lockBonusChange(
  db: DbExecutor,
  scope: SQL,
  changeId: string,
) {
  const [row] = await db
    .select()
    .from(bonusChange)
    .where(and(eq(bonusChange.id, changeId), scope))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

export async function findScopedBonusChange(
  db: DbExecutor,
  scope: SQL,
  changeId: string,
) {
  const [row] = await db
    .select()
    .from(bonusChange)
    .where(and(eq(bonusChange.id, changeId), scope))
    .limit(1);
  return row ?? null;
}

export async function decideBonusChange(
  db: DbExecutor,
  changeId: string,
  decision: Pick<
    typeof bonusChange.$inferInsert,
    'status' | 'decidedBy' | 'decidedAt' | 'declineReason' | 'scheme'
  >,
) {
  const [row] = await db
    .update(bonusChange)
    .set(decision)
    .where(and(eq(bonusChange.id, changeId), eq(bonusChange.status, 'PENDING')))
    .returning();
  return row!;
}

export const staleBonusRequest = and(
  eq(bonusChange.status, 'PENDING'),
  isNotNull(bonusChange.vacancyId),
  sql`(${vacancy.deletedAt} is not null or ${vacancy.status} not in ('OPEN', 'ON_HOLD'))`,
)!;

export async function listBonusChanges(
  db: DbExecutor,
  scope: SQL,
  status: (typeof BONUS_CHANGE_STATUSES)[number] | undefined,
  cursor: TimeUuidCursor | null,
  requestsOnly = false,
) {
  const stale = staleBonusRequest;
  const byStatus =
    status === undefined
      ? undefined
      : status === 'PENDING'
        ? sql`${bonusChange.status} = 'PENDING' and not (${stale})`
        : status === 'SUPERSEDED'
          ? or(eq(bonusChange.status, 'SUPERSEDED'), stale)
          : eq(bonusChange.status, status);
  return db
    .select({
      ...getTableColumns(bonusChange),
      status: sql<
        (typeof BONUS_CHANGE_STATUSES)[number]
      >`case when ${stale} then 'SUPERSEDED' else ${bonusChange.status} end`,
      targetName: sql<string>`coalesce(${position.name}, ${vacancy.title})`,
      requestedByName: appUser.fullName,
    })
    .from(bonusChange)
    .innerJoin(appUser, eq(appUser.id, bonusChange.requestedBy))
    .leftJoin(position, eq(position.id, bonusChange.positionId))
    .leftJoin(vacancy, eq(vacancy.id, bonusChange.vacancyId))
    .where(
      and(
        scope,
        byStatus,
        requestsOnly
          ? sql`not (${bonusChange.status} = 'APPROVED' and ${bonusChange.requestedBy} = ${bonusChange.decidedBy})`
          : undefined,
        cursor
          ? or(
              lt(bonusChange.requestedAt, cursor.at),
              and(
                eq(bonusChange.requestedAt, cursor.at),
                gt(bonusChange.id, cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(bonusChange.requestedAt), bonusChange.id)
    .limit(BONUS_CHANGE_PAGE + 1);
}

export async function listActiveAdminIds(db: DbExecutor): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: appUser.id })
    .from(appUser)
    .innerJoin(
      userRole,
      and(eq(userRole.userId, appUser.id), eq(userRole.role, 'ADMIN')),
    )
    .where(and(eq(appUser.isActive, true), isNotNull(appUser.activatedAt)))
    .orderBy(appUser.id);
  return rows.map((row) => row.id);
}
