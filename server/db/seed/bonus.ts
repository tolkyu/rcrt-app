import { and, eq, isNull, notInArray } from 'drizzle-orm';
import { fixedBonusFor } from '../../services/shared/fixed-bonus';
import type { DbExecutor } from '../index';
import { appSetting, application } from '../schema';

export async function launchSeedBonuses(
  tx: DbExecutor,
  launchedAt: Date,
): Promise<void> {
  const started = await tx
    .update(appSetting)
    .set({ bonusLaunchedAt: launchedAt })
    .where(and(eq(appSetting.id, 1), isNull(appSetting.bonusLaunchedAt)))
    .returning({ id: appSetting.id });
  if (!started.length) return;
  const rows = await tx
    .select({
      id: application.id,
      vacancyId: application.vacancyId,
      createdAt: application.createdAt,
    })
    .from(application)
    .where(
      and(
        isNull(application.deletedAt),
        isNull(application.bonusFixedAt),
        notInArray(application.stage, ['REJECTED', 'WITHDRAWN']),
      ),
    );
  for (const row of rows)
    await tx
      .update(application)
      .set(await fixedBonusFor(tx, row.vacancyId, row.createdAt))
      .where(eq(application.id, row.id));
}
