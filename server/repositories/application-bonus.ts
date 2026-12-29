import { eq } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { appSetting, position, vacancy } from '../db/schema';

export async function isBonusLaunched(db: DbExecutor): Promise<boolean> {
  const [row] = await db
    .select({ launchedAt: appSetting.bonusLaunchedAt })
    .from(appSetting)
    .where(eq(appSetting.id, 1))
    .for('key share');
  return Boolean(row?.launchedAt);
}

export async function lockVacancyBonusSource(
  db: DbExecutor,
  vacancyId: string,
) {
  const [row] = await db
    .select({
      positionId: vacancy.positionId,
      override: vacancy.bonusOverride,
      amountMinor: vacancy.bonusAmountMinor,
    })
    .from(vacancy)
    .where(eq(vacancy.id, vacancyId))
    .for('share');
  return row!;
}

export async function lockPositionBonusTerms(
  db: DbExecutor,
  positionId: string,
) {
  const [row] = await db
    .select({
      amountMinor: position.bonusAmountMinor,
      scheme: position.bonusScheme,
    })
    .from(position)
    .where(eq(position.id, positionId))
    .for('share');
  return row!;
}
