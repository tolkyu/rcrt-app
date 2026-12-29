import { randomUUID } from 'node:crypto';
import { and, eq, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { fixedClock } from '../../domain/clock';
import { fixedBonusFor } from '../../services/shared/fixed-bonus';
import { syncBonusParts } from '../../services/shared/sync-bonus-parts';
import type { DbExecutor } from '../index';
import { appSetting, application, bonusPart } from '../schema';

export async function launchSeedBonuses(
  tx: DbExecutor,
  launchedAt: Date,
): Promise<boolean> {
  const started = await tx
    .update(appSetting)
    .set({ bonusLaunchedAt: launchedAt })
    .where(and(eq(appSetting.id, 1), isNull(appSetting.bonusLaunchedAt)))
    .returning({ id: appSetting.id });
  if (!started.length) return false;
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
  return true;
}

export async function seedDemoBonusParts(
  tx: DbExecutor,
  at: Date,
  paid: {
    readonly applicationId: string;
    readonly paidBy: string;
    readonly paidAt: Date;
    readonly payoutMonth: string;
  },
): Promise<void> {
  const ctx = {
    auth: null,
    db: tx,
    clock: fixedClock(at),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
  const rows = await tx
    .select({ id: application.id })
    .from(application)
    .where(
      and(
        isNull(application.deletedAt),
        isNotNull(application.bonusAmountMinor),
      ),
    )
    .orderBy(application.id);
  for (const row of rows) await syncBonusParts(tx, ctx, row.id);
  const { applicationId, ...payment } = paid;
  await tx
    .update(bonusPart)
    .set({ ...payment, state: 'PAID', updatedAt: payment.paidAt })
    .where(
      and(
        eq(bonusPart.applicationId, applicationId),
        eq(bonusPart.kind, 'DAY_30'),
        eq(bonusPart.state, 'EARNED'),
      ),
    );
}
