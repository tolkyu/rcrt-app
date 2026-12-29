import { and, eq, isNull } from 'drizzle-orm';
import type { DbExecutor } from '../index';
import { appSetting } from '../schema';

export async function launchSeedBonuses(
  tx: DbExecutor,
  launchedAt: Date,
): Promise<void> {
  await tx
    .update(appSetting)
    .set({ bonusLaunchedAt: launchedAt })
    .where(and(eq(appSetting.id, 1), isNull(appSetting.bonusLaunchedAt)));
}
