import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { DbExecutor } from '../db';
import {
  application,
  appSetting,
  candidate,
  position,
  vacancy,
} from '../db/schema';

const unfixedInWork = and(
  isNull(application.deletedAt),
  isNull(application.bonusFixedAt),
  inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
);

const effectiveAmount = sql`case
  when ${position.bonusScheme} is null then null
  when ${vacancy.bonusOverride} then ${vacancy.bonusAmountMinor}
  else ${position.bonusAmountMinor} end`;

export async function listLaunchTargets(db: DbExecutor) {
  return db
    .select({
      positionId: position.id,
      positionName: position.name,
      applicationCount: count(),
      hasAmount: sql<boolean>`bool_and(${effectiveAmount} is not null)`,
      withAmount: sql<number>`count(*) filter (where ${effectiveAmount} is not null)::int`,
    })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(position, eq(position.id, vacancy.positionId))
    .where(unfixedInWork)
    .groupBy(position.id, position.name)
    .orderBy(asc(position.name), asc(position.id));
}

export async function findBonusLaunch(db: DbExecutor): Promise<Date | null> {
  const [row] = await db
    .select({ launchedAt: appSetting.bonusLaunchedAt })
    .from(appSetting)
    .where(eq(appSetting.id, 1));
  return row!.launchedAt;
}

export async function lockRowsInWork(db: DbExecutor): Promise<void> {
  const rows = await db
    .select({
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
      id: application.id,
    })
    .from(application)
    .where(unfixedInWork);
  if (!rows.length) return;
  await db
    .select({ id: candidate.id })
    .from(candidate)
    .where(
      inArray(
        candidate.id,
        rows.map((row) => row.candidateId),
      ),
    )
    .orderBy(asc(candidate.id))
    .for('no key update');
  await db
    .select({ id: vacancy.id })
    .from(vacancy)
    .where(
      inArray(
        vacancy.id,
        rows.map((row) => row.vacancyId),
      ),
    )
    .orderBy(asc(vacancy.id))
    .for('share');
  await db
    .select({ id: application.id })
    .from(application)
    .where(
      inArray(
        application.id,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(application.id))
    .for('update');
}

export async function lockBonusLaunch(db: DbExecutor): Promise<Date | null> {
  const [row] = await db
    .select({ launchedAt: appSetting.bonusLaunchedAt })
    .from(appSetting)
    .where(eq(appSetting.id, 1))
    .for('update');
  return row!.launchedAt;
}

export async function markBonusLaunched(
  db: DbExecutor,
  now: Date,
): Promise<void> {
  await db
    .update(appSetting)
    .set({ bonusLaunchedAt: now })
    .where(eq(appSetting.id, 1));
}

export async function reselectRowsInWork(db: DbExecutor) {
  return db
    .select({ id: application.id, vacancyId: application.vacancyId })
    .from(application)
    .where(unfixedInWork)
    .orderBy(asc(application.id))
    .for('update');
}

export async function fixRowsInWork(
  db: DbExecutor,
  now: Date,
  targets: Awaited<ReturnType<typeof reselectRowsInWork>>,
): Promise<number> {
  if (!targets.length) return 0;
  const sources = await db
    .select({ positionId: vacancy.positionId })
    .from(vacancy)
    .where(
      inArray(
        vacancy.id,
        targets.map((row) => row.vacancyId),
      ),
    )
    .orderBy(asc(vacancy.id))
    .for('share');
  await db
    .select({ id: position.id })
    .from(position)
    .where(
      inArray(
        position.id,
        sources.flatMap((row) => (row.positionId ? [row.positionId] : [])),
      ),
    )
    .orderBy(asc(position.id))
    .for('share');
  const rows = await db
    .update(application)
    .set({
      bonusAmountMinor: sql`${effectiveAmount}`,
      bonusScheme: sql`case when ${effectiveAmount} is not null then ${position.bonusScheme} end`,
      bonusFixedAt: now,
    })
    .from(vacancy)
    .innerJoin(position, eq(position.id, vacancy.positionId))
    .where(
      and(
        eq(vacancy.id, application.vacancyId),
        unfixedInWork,
        inArray(
          application.id,
          targets.map((row) => row.id),
        ),
      ),
    )
    .returning({ amount: application.bonusAmountMinor });
  return rows.filter((row) => row.amount !== null).length;
}
